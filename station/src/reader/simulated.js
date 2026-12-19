'use strict';

// "Simulated reader (no hardware)": a fake reader holding a VirtualTag from packages/ntag424,
// so the whole station flow can be demonstrated and tested without an ACR122U.

const { EventEmitter } = require('node:events');
const { ReaderError } = require('./errors');

const SIM_ID = 'sim';
const SIM_NAME = 'Simulated reader (no hardware)';

let ntagPromise = null;
function loadNtag424() {
  if (!ntagPromise) ntagPromise = import('ntag424');
  return ntagPromise;
}

class SimulatedReader extends EventEmitter {
  constructor({ loadNtag = loadNtag424, latencyMs = 60 } = {}) {
    super();
    this.id = SIM_ID;
    this.name = SIM_NAME;
    this.simulated = true;
    this.loadNtag = loadNtag;
    this.latencyMs = latencyMs;
    this.plugged = true;
    this.tag = null;
    this.tagGen = 0; // bumps whenever the tag changes, so a stale connection fails like a moved tag
  }

  start() {}
  stop() {}

  status() {
    return { connected: this.plugged, card: this.plugged && !!this.tag };
  }

  emitStatus() {
    this.emit('status', this.status());
  }

  // action: place | place_not_blank | place_fail | remove | unplug | plug
  async simulate(action, opts = {}) {
    switch (action) {
      case 'place':
      case 'place_not_blank':
      case 'place_fail': {
        if (!this.plugged) throw new ReaderError('reader_lost', 'The simulated reader is unplugged');
        if (this.tag) this.remove(); // swap: take the old tag off first
        const { VirtualTag } = await this.loadNtag();
        const options = {};
        if (action === 'place_not_blank') options.notBlank = true;
        if (action === 'place_fail') options.failAtStep = Number(opts.step) || 5;
        // Let the "removed" status settle before the new tag appears.
        await new Promise((r) => setTimeout(r, 30));
        this.tag = new VirtualTag(options);
        this.tagGen++;
        this.emitStatus();
        return { uid: hex(this.tag.uid) };
      }
      case 'remove':
        this.remove();
        return {};
      case 'unplug':
        this.plugged = false;
        this.tag = null;
        this.tagGen++;
        this.emitStatus();
        return {};
      case 'plug':
        this.plugged = true;
        this.emitStatus();
        return {};
      default:
        throw new Error('Unknown simulation: ' + action);
    }
  }

  remove() {
    if (!this.tag) return;
    this.tag = null;
    this.tagGen++;
    this.emitStatus();
  }

  async connect() {
    if (!this.plugged) throw new ReaderError('reader_lost', 'Reader not found');
    if (!this.tag) throw new ReaderError('no_card', 'No tag on the reader');
    const tag = this.tag;
    const gen = this.tagGen;
    const reader = this;
    let closed = false;
    return {
      async transceive(apdu) {
        if (closed) throw new ReaderError('card_removed', 'Card connection closed');
        if (reader.latencyMs) await new Promise((r) => setTimeout(r, reader.latencyMs));
        if (!reader.plugged) throw new ReaderError('reader_lost', 'Reader not found');
        if (reader.tagGen !== gen) throw new ReaderError('card_removed', 'The tag moved off the reader');
        // ACR122U pseudo-APDUs other than GET UID are answered by the "reader".
        const b = Buffer.from(apdu);
        if (b[0] === 0xff && b[1] !== 0xca) return Buffer.from([0x90, 0x00]);
        return Buffer.from(await tag.transceive(b));
      },
      close() { closed = true; },
    };
  }
}

function hex(v) {
  if (v == null) return '';
  return Buffer.isBuffer(v) || v instanceof Uint8Array ? Buffer.from(v).toString('hex').toUpperCase() : String(v).toUpperCase();
}

module.exports = { SimulatedReader, SIM_ID, SIM_NAME, loadNtag424 };
