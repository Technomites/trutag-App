'use strict';

// PC/SC through Windows winscard.dll (koffi FFI). Works with any CCID/PC/SC reader;
// tested target is the ACS ACR122U. Everything here runs in the Electron MAIN process.

const { EventEmitter } = require('node:events');
const { ReaderError, SCARD, fromScard } = require('./errors');

const SCOPE_USER = 0;
const SHARE_SHARED = 2;
const PROTOCOL_T0 = 1;
const PROTOCOL_T1 = 2;
const LEAVE_CARD = 0;
const STATE_UNAWARE = 0x0;
const STATE_UNAVAILABLE = 0x8;
const STATE_EMPTY = 0x10;
const STATE_PRESENT = 0x20;
const STATE_MUTE = 0x200;

let lib = null; // lazily bound functions
let loadError = null;

function bind() {
  if (lib || loadError) return lib;
  try {
    if (process.platform !== 'win32') throw new Error('PC/SC binding is written for Windows (winscard.dll)');
    const koffi = require('koffi');
    const dll = koffi.load('winscard.dll');
    const READERSTATE = koffi.struct('SCARD_READERSTATEW', {
      szReader: 'str16',
      pvUserData: 'void *',
      dwCurrentState: 'uint32',
      dwEventState: 'uint32',
      cbAtr: 'uint32',
      rgbAtr: koffi.array('uint8', 36),
    });
    const IOREQ = koffi.struct('SCARD_IO_REQUEST', { dwProtocol: 'uint32', cbPciLength: 'uint32' });
    lib = {
      koffi,
      READERSTATE,
      IOREQ,
      establish: dll.func('int32 __stdcall SCardEstablishContext(uint32 dwScope, void *r1, void *r2, _Out_ uintptr_t *ctx)'),
      release: dll.func('int32 __stdcall SCardReleaseContext(uintptr_t ctx)'),
      isValid: dll.func('int32 __stdcall SCardIsValidContext(uintptr_t ctx)'),
      list: dll.func('int32 __stdcall SCardListReadersW(uintptr_t ctx, str16 groups, void *buf, _Inout_ uint32 *len)'),
      status: dll.func('int32 __stdcall SCardGetStatusChangeW(uintptr_t ctx, uint32 timeout, _Inout_ SCARD_READERSTATEW *states, uint32 n)'),
      connect: dll.func('int32 __stdcall SCardConnectW(uintptr_t ctx, str16 reader, uint32 share, uint32 protocols, _Out_ uintptr_t *card, _Out_ uint32 *active)'),
      disconnect: dll.func('int32 __stdcall SCardDisconnect(uintptr_t card, uint32 disposition)'),
      transmit: dll.func('int32 __stdcall SCardTransmit(uintptr_t card, SCARD_IO_REQUEST *sendPci, void *send, uint32 sendLen, void *recvPci, void *recv, _Inout_ uint32 *recvLen)'),
    };
  } catch (e) {
    loadError = e;
    lib = null;
  }
  return lib;
}

// One PC/SC context for the whole app. Windows stops the Smart Card service when the last reader
// is unplugged, which invalidates the context, so we re-establish it whenever a call says so.
class PcscContext {
  constructor() {
    this.ctx = null;
  }

  available() {
    return !!bind();
  }

  unavailableReason() {
    bind();
    return loadError ? loadError.message : null;
  }

  ensure() {
    const l = bind();
    if (!l) return null;
    if (this.ctx !== null && l.isValid(this.ctx) === 0) return this.ctx;
    this.drop();
    const out = [null];
    const rc = l.establish(SCOPE_USER, null, null, out);
    if (rc !== 0) return null; // usually SCARD_E_NO_SERVICE: no reader plugged in yet
    this.ctx = out[0];
    return this.ctx;
  }

  drop() {
    if (this.ctx !== null && lib) {
      try { lib.release(this.ctx); } catch { /* ignore */ }
    }
    this.ctx = null;
  }

  listReaders() {
    const l = bind();
    const ctx = this.ensure();
    if (!l || ctx === null) return [];
    const len = [0];
    let rc = l.list(ctx, null, null, len);
    if ((rc >>> 0) === SCARD.E_NO_READERS_AVAILABLE) return [];
    if (rc !== 0) { this.drop(); return []; }
    const buf = Buffer.alloc(len[0] * 2);
    rc = l.list(ctx, null, buf, len);
    if (rc !== 0) { if ((rc >>> 0) !== SCARD.E_NO_READERS_AVAILABLE) this.drop(); return []; }
    return buf.toString('utf16le', 0, len[0] * 2).split('\0').filter(Boolean);
  }

  // → { connected, card } without blocking (timeout 0)
  readerState(name) {
    const l = bind();
    const ctx = this.ensure();
    if (!l || ctx === null) return { connected: false, card: false };
    const st = { szReader: name, pvUserData: null, dwCurrentState: STATE_UNAWARE, dwEventState: 0, cbAtr: 0, rgbAtr: new Array(36).fill(0) };
    const rc = l.status(ctx, 0, st, 1);
    if (rc !== 0) {
      const u = rc >>> 0;
      if (u === SCARD.E_TIMEOUT) return { connected: true, card: false };
      if (u === SCARD.E_NO_SERVICE || u === SCARD.E_SERVICE_STOPPED || u === SCARD.E_INVALID_HANDLE) this.drop();
      return { connected: false, card: false };
    }
    const ev = st.dwEventState >>> 0;
    if (ev & STATE_UNAVAILABLE) return { connected: false, card: false };
    const card = !!(ev & STATE_PRESENT) && !(ev & STATE_MUTE) && !(ev & STATE_EMPTY);
    return { connected: true, card };
  }

  connect(name) {
    const l = bind();
    const ctx = this.ensure();
    if (!l) throw new ReaderError('reader_error', 'PC/SC is not available: ' + (loadError && loadError.message));
    if (ctx === null) throw new ReaderError('reader_lost', 'Reader not found');
    const card = [null];
    const proto = [0];
    const rc = l.connect(ctx, name, SHARE_SHARED, PROTOCOL_T0 | PROTOCOL_T1, card, proto);
    if (rc !== 0) throw fromScard(rc, 'connect');
    return new PcscCard(card[0], proto[0]);
  }
}

class PcscCard {
  constructor(handle, protocol) {
    this.handle = handle;
    this.protocol = protocol;
    this.closed = false;
  }

  // APDU in, response (data + SW1 SW2) out. Runs on a koffi worker thread so the UI never stalls.
  transceive(apdu) {
    const l = bind();
    if (this.closed) return Promise.reject(new ReaderError('card_removed', 'Card connection closed'));
    const send = Buffer.isBuffer(apdu) ? apdu : Buffer.from(apdu);
    const recv = Buffer.alloc(264);
    const recvLen = [recv.length];
    const pci = { dwProtocol: this.protocol, cbPciLength: 8 };
    return new Promise((resolve, reject) => {
      l.transmit.async(this.handle, pci, send, send.length, null, recv, recvLen, (err, rc) => {
        if (err) return reject(new ReaderError('reader_error', err.message));
        if (rc !== 0) return reject(fromScard(rc, 'transmit'));
        resolve(Buffer.from(recv.subarray(0, recvLen[0])));
      });
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { bind().disconnect(this.handle, LEAVE_CARD); } catch { /* ignore */ }
  }
}

const shared = new PcscContext();

// A selected PC/SC reader. Polls every 300 ms (non-blocking) and emits
// 'status' {connected, card} whenever the reader or card presence changes.
class PcscReader extends EventEmitter {
  constructor(name, { pollMs = 300, context = shared } = {}) {
    super();
    this.id = 'pcsc:' + name;
    this.name = name;
    this.simulated = false;
    this.ctx = context;
    this.pollMs = pollMs;
    this.state = { connected: false, card: false };
    this.timer = null;
    this.buzzerOff = false;
  }

  start() {
    if (this.timer) return;
    this.poll();
    this.timer = setInterval(() => this.poll(), this.pollMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  poll() {
    let next;
    try {
      const names = this.ctx.listReaders();
      next = names.includes(this.name) ? this.ctx.readerState(this.name) : { connected: false, card: false };
    } catch {
      next = { connected: false, card: false };
    }
    if (next.connected !== this.state.connected || next.card !== this.state.card) {
      this.state = next;
      this.emit('status', { ...next });
    }
  }

  status() {
    return { ...this.state };
  }

  async connect() {
    const card = this.ctx.connect(this.name);
    if (/ACR122/i.test(this.name) && !this.buzzerOff) {
      // ACR122U pseudo-APDU: buzzer off on card detection (optional; ignore failures).
      this.buzzerOff = true;
      try { await card.transceive(Buffer.from([0xff, 0x00, 0x52, 0x00, 0x00])); } catch { /* ignore */ }
    }
    return card;
  }
}

function listPcscReaders() {
  return shared.listReaders();
}

function pcscAvailable() {
  return shared.available();
}

module.exports = { PcscReader, PcscContext, PcscCard, listPcscReaders, pcscAvailable, pcscUnavailableReason: () => shared.unavailableReason() };
