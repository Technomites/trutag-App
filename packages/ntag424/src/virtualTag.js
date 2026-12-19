// In-memory simulator of a factory-blank NTAG 424 DNA (application level, EV2 secure messaging, SDM/SUN mirroring).
import { randomBytes } from 'node:crypto';
import {
  aesCbcDecrypt,
  aesCbcEncrypt,
  ZERO_IV,
  padIso9797M2,
  unpadIso9797M2,
  crc32nk,
  xor,
  rotl1,
  le24,
  readLe24,
  safeEqual,
  aesCmac,
  truncMac,
} from './crypto.js';
import { ev2SessionKeys, ivCommand, ivResponse, macCommand, macResponse } from './ev2.js';
import { encryptPiccData, sdmSessionKeys } from './sdm.js';
import { parseChangeFileSettings, encodeGetFileSettings, ACCESS_FREE, ACCESS_NONE } from './fileSettings.js';
import { parseNdefUri } from './ndef.js';
import { NDEF_APP_DF_NAME } from './ntag424.js';

const SW = {
  OK_ISO: 0x9000,
  OK: 0x9100,
  MORE: 0x91af,
  INTEGRITY: 0x911e,
  NO_KEY: 0x9140,
  LENGTH: 0x917e,
  DENIED: 0x919d,
  PARAM: 0x919e,
  AUTH: 0x91ae,
  BOUNDARY: 0x91be,
  MEMORY: 0x91ee,
  NOT_FOUND: 0x91f0,
  ILLEGAL: 0x911c,
  ISO_NOT_FOUND: 0x6a82,
  ISO_CLA: 0x6e00,
  ISO_LEN: 0x6700,
};

function swBuf(sw) {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(sw);
  return b;
}

function reply(data, sw) {
  return Buffer.concat([data ?? Buffer.alloc(0), swBuf(sw)]);
}

class TagError extends Error {
  constructor(sw) {
    super(`tag status ${sw.toString(16)}`);
    this.sw = sw;
  }
}

// Default CC file (NFC Forum Type 4, NDEF file E104, 256 bytes, free read/write).
const DEFAULT_CC = Buffer.from('001720010000FF0406E10401000000' + '0506E1050080828300000000000000000000', 'hex').subarray(0, 32);

export class VirtualTag {
  /**
   * @param {{ uid?: Buffer|string, notBlank?: boolean, failAtStep?: 1|2|3|4|5|6|null }} [opts]
   * failAtStep simulates a fault during personalize(): 1 select fails, 2 WriteData memory error,
   * 3 first ChangeFileSettings rejected, 4 ChangeKey integrity error, 5 second ChangeFileSettings (lock) rejected,
   * 6 the tag mirrors a corrupted CMAC so the test read fails.
   */
  constructor(opts = {}) {
    const uid = opts.uid ? (typeof opts.uid === 'string' ? Buffer.from(opts.uid, 'hex') : Buffer.from(opts.uid)) : Buffer.concat([Buffer.from([0x04]), randomBytes(6)]);
    if (uid.length !== 7) throw new RangeError('UID must be 7 bytes');
    this.uid = uid;
    this.failAtStep = opts.failAtStep ?? null;
    this.keys = Array.from({ length: 5 }, () => Buffer.alloc(16));
    this.keyVersions = [0, 0, 0, 0, 0];
    if (opts.notBlank) this.keys[0] = randomBytes(16);
    const settings = (option, b0, b1) => Buffer.from([option, b0, b1]);
    this.files = {
      1: { type: 0, size: 32, data: Buffer.concat([DEFAULT_CC, Buffer.alloc(32 - DEFAULT_CC.length)]), settingsBytes: settings(0x00, 0x00, 0xe0) },
      2: { type: 0, size: 256, data: Buffer.alloc(256), settingsBytes: settings(0x00, 0xe0, 0xee) },
      3: { type: 0, size: 128, data: Buffer.alloc(128), settingsBytes: settings(0x03, 0x30, 0x23) },
    };
    for (const f of Object.values(this.files)) f.settings = parseChangeFileSettings(f.settingsBytes);
    this.sdmReadCtr = 0;
    this.selected = false;
    this.session = null;
    this.pending = null;
    this.sdmImage = null;
    this.changeFileSettingsCount = 0;
    this.log = [];
  }

  get uidHex() {
    return this.uid.toString('hex').toUpperCase();
  }

  /** PC/SC-style transceive. Always resolves with response bytes || SW1 SW2. */
  async transceive(apdu) {
    apdu = Buffer.from(apdu);
    try {
      return this._handle(apdu);
    } catch (e) {
      if (e instanceof TagError) {
        this.session = null;
        this.pending = null;
        return reply(null, e.sw);
      }
      return reply(null, 0x6f00);
    }
  }

  /** Simulate a phone tap: fresh field/selection, plain read of the NDEF file. Returns the URL the phone sees. */
  tap() {
    this.selected = true;
    this.session = null;
    this.pending = null;
    this.sdmImage = null;
    const f = this.files[2];
    if (f.settings.access.read !== ACCESS_FREE) return null;
    return parseNdefUri(this._readImage(f));
  }

  // ---------------------------------------------------------------- internals

  _handle(apdu) {
    if (apdu.length < 4) return reply(null, SW.ISO_LEN);
    const [cla, ins] = apdu;
    let data = Buffer.alloc(0);
    if (apdu.length > 5) {
      const lc = apdu[4];
      if (apdu.length < 5 + lc) return reply(null, SW.ISO_LEN);
      data = apdu.subarray(5, 5 + lc);
    }
    if (cla === 0xff && ins === 0xca) return reply(this.uid, SW.OK_ISO);
    if (cla === 0x00 && ins === 0xa4) return this._select(data);
    if (cla !== 0x90) return reply(null, SW.ISO_CLA);
    if (!this.selected) throw new TagError(0x91a0);
    this.log.push(ins);

    if (ins === 0xaf) {
      const p = this.pending;
      this.pending = null;
      if (p?.type === 'auth') return this._authPart2(p, data);
      if (p?.type === 'version') return this._versionNext(p);
      throw new TagError(SW.ILLEGAL);
    }
    this.pending = null;
    switch (ins) {
      case 0x71:
        return this._authPart1(data);
      case 0x60:
        return this._getVersion(data);
      case 0x51:
        return this._getCardUid(data);
      case 0xad:
        return this._readData(data);
      case 0x8d:
        return this._writeData(data);
      case 0xf5:
        return this._getFileSettings(data);
      case 0x5f:
        return this._changeFileSettings(data);
      case 0xc4:
        return this._changeKey(data);
      default:
        throw new TagError(SW.ILLEGAL);
    }
  }

  _select(data) {
    if (this.failAtStep === 1) return reply(null, SW.ISO_NOT_FOUND);
    if (!data.equals(NDEF_APP_DF_NAME)) return reply(null, SW.ISO_NOT_FOUND);
    this.selected = true;
    this.session = null;
    this.pending = null;
    this.sdmImage = null;
    return reply(null, SW.OK_ISO);
  }

  _authPart1(data) {
    this.session = null;
    if (data.length < 2) throw new TagError(SW.LENGTH);
    const keyNo = data[0];
    if (keyNo > 4) throw new TagError(SW.NO_KEY);
    const rndB = randomBytes(16);
    this.pending = { type: 'auth', keyNo, rndB };
    return reply(aesCbcEncrypt(this.keys[keyNo], ZERO_IV, rndB), SW.MORE);
  }

  _authPart2({ keyNo, rndB }, data) {
    if (data.length !== 32) throw new TagError(SW.LENGTH);
    const key = this.keys[keyNo];
    const dec = aesCbcDecrypt(key, ZERO_IV, data);
    const rndA = dec.subarray(0, 16);
    if (!safeEqual(dec.subarray(16, 32), rotl1(rndB))) throw new TagError(SW.AUTH);
    const ti = randomBytes(4);
    const resp = aesCbcEncrypt(key, ZERO_IV, Buffer.concat([ti, rotl1(rndA), Buffer.alloc(6), Buffer.alloc(6)]));
    const { encKey, macKey } = ev2SessionKeys(key, rndA, rndB);
    this.session = { keyNo, ti, ctr: 0, encKey, macKey };
    return reply(resp, SW.OK);
  }

  /** Verify command MAC for MAC/Full commands. Returns the (decrypted) command data. */
  _secureIn(ins, header, body, mode) {
    const s = this.session;
    if (!s) throw new TagError(SW.AUTH);
    if (body.length < 8) throw new TagError(SW.LENGTH);
    const enc = body.subarray(0, body.length - 8);
    const mac = body.subarray(body.length - 8);
    if (!safeEqual(mac, macCommand(s.macKey, ins, s.ctr, s.ti, header, enc))) throw new TagError(SW.INTEGRITY);
    if (mode !== 'full' || enc.length === 0) return enc;
    if (enc.length % 16) throw new TagError(SW.LENGTH);
    const plain = unpadIso9797M2(aesCbcDecrypt(s.encKey, ivCommand(s.encKey, s.ti, s.ctr), enc));
    if (!plain) throw new TagError(SW.INTEGRITY);
    return plain;
  }

  /** Build a successful response, incrementing CmdCtr when authenticated. */
  _secureOut(data, mode) {
    const s = this.session;
    if (!s) return reply(data, SW.OK);
    s.ctr = (s.ctr + 1) & 0xffff;
    if (mode === 'plain') return reply(data, SW.OK);
    let body = data ?? Buffer.alloc(0);
    if (mode === 'full' && body.length) body = aesCbcEncrypt(s.encKey, ivResponse(s.encKey, s.ti, s.ctr), padIso9797M2(body));
    return reply(Buffer.concat([body, macResponse(s.macKey, 0x00, s.ctr, s.ti, body)]), SW.OK);
  }

  _getVersion(data) {
    const s = this.session;
    if (s) {
      if (!safeEqual(data, macCommand(s.macKey, 0x60, s.ctr, s.ti, Buffer.alloc(0), Buffer.alloc(0)))) throw new TagError(SW.INTEGRITY);
    }
    const hw = Buffer.from([0x04, 0x04, 0x02, 0x30, 0x00, 0x11, 0x05]);
    const sw = Buffer.from([0x04, 0x04, 0x02, 0x01, 0x02, 0x11, 0x05]);
    const prod = Buffer.concat([this.uid, Buffer.from([0xcf, 0x39, 0x41, 0xb2, 0x51]), Buffer.from([0x30, 0x26])]);
    this.pending = { type: 'version', frames: [sw, prod], all: [hw] };
    return reply(hw, SW.MORE);
  }

  _versionNext(p) {
    const frame = p.frames.shift();
    p.all.push(frame);
    if (p.frames.length) {
      this.pending = p;
      return reply(frame, SW.MORE);
    }
    const s = this.session;
    if (!s) return reply(frame, SW.OK);
    s.ctr = (s.ctr + 1) & 0xffff;
    return reply(Buffer.concat([frame, macResponse(s.macKey, 0x00, s.ctr, s.ti, Buffer.concat(p.all))]), SW.OK);
  }

  _getCardUid(data) {
    this._secureIn(0x51, Buffer.alloc(0), data, 'mac');
    return this._secureOut(this.uid, 'full');
  }

  _file(no) {
    const f = this.files[no];
    if (!f) throw new TagError(SW.NOT_FOUND);
    return f;
  }

  /** Effective comm mode for an access: free access -> plain; otherwise the file's comm mode with key check. */
  _accessMode(f, rights) {
    if (rights.includes(ACCESS_FREE)) return 'plain';
    const s = this.session;
    if (!s || !rights.includes(s.keyNo)) throw new TagError(SW.DENIED);
    return f.settings.commMode;
  }

  _readImage(f) {
    const sdm = f.settings.sdmEnabled ? f.settings.sdm : null;
    if (!sdm) return f.data;
    if (this.sdmImage) return this.sdmImage;
    if (this.sdmReadCtr >= 0xffffff) return f.data;
    this.sdmReadCtr += 1;
    const img = Buffer.from(f.data);
    const ctr = this.sdmReadCtr;
    if (sdm.metaRead <= 4 && sdm.piccOffset != null) {
      const picc = encryptPiccData(this.keys[sdm.metaRead], this.uid, ctr, randomBytes(5));
      img.write(picc.toString('hex').toUpperCase(), sdm.piccOffset, 'ascii');
    } else if (sdm.metaRead === ACCESS_FREE) {
      if (sdm.uidMirror) img.write(this.uidHex, sdm.uidOffset, 'ascii');
      if (sdm.ctrMirror) img.write(le24(ctr).reverse().toString('hex').toUpperCase(), sdm.ctrOffset, 'ascii');
    }
    if (sdm.fileRead <= 4) {
      const { macKey } = sdmSessionKeys(this.keys[sdm.fileRead], this.uid, ctr);
      let mac = truncMac(aesCmac(macKey, img.subarray(sdm.macInputOffset, sdm.macOffset)));
      if (this.failAtStep === 6) mac = xor(mac, Buffer.from('0100000000000000', 'hex'));
      img.write(mac.toString('hex').toUpperCase(), sdm.macOffset, 'ascii');
    }
    this.sdmImage = img;
    return img;
  }

  _readData(data) {
    if (data.length < 7) throw new TagError(SW.LENGTH);
    const header = data.subarray(0, 7);
    const f = this._file(header[0]);
    const off = readLe24(header, 1);
    let len = readLe24(header, 4);
    const a = f.settings.access;
    const mode = this._accessMode(f, [a.read, a.readWrite]);
    if (mode !== 'plain') this._secureIn(0xad, header, data.subarray(7), 'mac');
    if (len === 0) len = f.size - off;
    if (off + len > f.size) throw new TagError(SW.BOUNDARY);
    const free = a.read === ACCESS_FREE && !this.session;
    const src = free ? this._readImage(f) : f.data;
    return this._secureOut(Buffer.from(src.subarray(off, off + len)), mode);
  }

  _writeData(data) {
    if (this.failAtStep === 2) throw new TagError(SW.MEMORY);
    if (data.length < 7) throw new TagError(SW.LENGTH);
    const header = data.subarray(0, 7);
    const f = this._file(header[0]);
    const off = readLe24(header, 1);
    const len = readLe24(header, 4);
    const a = f.settings.access;
    const mode = this._accessMode(f, [a.write, a.readWrite]);
    const body = mode === 'plain' ? data.subarray(7) : this._secureIn(0x8d, header, data.subarray(7), mode);
    if (body.length !== len) throw new TagError(SW.LENGTH);
    if (off + len > f.size) throw new TagError(SW.BOUNDARY);
    body.copy(f.data, off);
    this.sdmImage = null;
    return this._secureOut(null, mode === 'plain' ? 'plain' : 'mac');
  }

  _getFileSettings(data) {
    if (data.length < 1) throw new TagError(SW.LENGTH);
    const header = data.subarray(0, 1);
    const f = this._file(header[0]);
    if (this.session) this._secureIn(0xf5, header, data.subarray(1), 'mac');
    return this._secureOut(encodeGetFileSettings(f.type, f.size, f.settingsBytes), this.session ? 'mac' : 'plain');
  }

  _changeFileSettings(data) {
    if (data.length < 1) throw new TagError(SW.LENGTH);
    const header = data.subarray(0, 1);
    const f = this._file(header[0]);
    const s = this.session;
    if (!s || s.keyNo !== f.settings.access.change) throw new TagError(s ? SW.DENIED : SW.AUTH);
    const plain = this._secureIn(0x5f, header, data.subarray(1), 'full');
    this.changeFileSettingsCount += 1;
    if (this.failAtStep === 3 && this.changeFileSettingsCount === 1) throw new TagError(SW.PARAM);
    if (this.failAtStep === 5 && this.changeFileSettingsCount === 2) throw new TagError(SW.PARAM);
    let parsed;
    try {
      parsed = parseChangeFileSettings(plain);
    } catch {
      throw new TagError(SW.LENGTH);
    }
    if (parsed.sdmEnabled) this._validateSdm(f, parsed.sdm);
    f.settingsBytes = Buffer.from(plain);
    f.settings = parsed;
    this.sdmImage = null;
    return this._secureOut(null, 'mac');
  }

  _validateSdm(f, sdm) {
    const inFile = (off, n) => off != null && off + n <= f.size;
    if (!sdm.ascii) throw new TagError(SW.PARAM);
    if (sdm.metaRead <= 4) {
      if (!sdm.uidMirror && !sdm.ctrMirror) throw new TagError(SW.PARAM);
      if (!inFile(sdm.piccOffset, 32)) throw new TagError(SW.BOUNDARY);
    } else if (sdm.metaRead === ACCESS_FREE) {
      if (sdm.uidMirror && !inFile(sdm.uidOffset, 14)) throw new TagError(SW.BOUNDARY);
      if (sdm.ctrMirror && !inFile(sdm.ctrOffset, 6)) throw new TagError(SW.BOUNDARY);
    } else if (sdm.metaRead !== ACCESS_NONE) {
      throw new TagError(SW.PARAM);
    }
    if (sdm.fileRead <= 4) {
      if (!inFile(sdm.macOffset, 16)) throw new TagError(SW.BOUNDARY);
      if (sdm.macInputOffset > sdm.macOffset) throw new TagError(SW.PARAM);
      if (sdm.metaRead <= 4 && sdm.piccOffset + 32 > sdm.macOffset && sdm.piccOffset < sdm.macOffset + 16) throw new TagError(SW.PARAM);
    } else if (sdm.fileRead !== ACCESS_NONE) {
      throw new TagError(SW.PARAM);
    }
  }

  _changeKey(data) {
    if (data.length < 1) throw new TagError(SW.LENGTH);
    const header = data.subarray(0, 1);
    const keyNo = header[0];
    const s = this.session;
    if (!s) throw new TagError(SW.AUTH);
    if (s.keyNo !== 0) throw new TagError(SW.DENIED);
    if (keyNo > 4) throw new TagError(SW.NO_KEY);
    const plain = this._secureIn(0xc4, header, data.subarray(1), 'full');
    if (this.failAtStep === 4) throw new TagError(SW.INTEGRITY);
    if (keyNo === s.keyNo) {
      if (plain.length !== 17) throw new TagError(SW.LENGTH);
      this.keys[keyNo] = Buffer.from(plain.subarray(0, 16));
      this.keyVersions[keyNo] = plain[16];
      this.session = null; // session ends, response without MAC
      return reply(null, SW.OK);
    }
    if (plain.length !== 21) throw new TagError(SW.LENGTH);
    const newKey = xor(plain.subarray(0, 16), this.keys[keyNo]);
    if (!safeEqual(crc32nk(newKey), plain.subarray(17, 21))) throw new TagError(SW.INTEGRITY);
    this.keys[keyNo] = newKey;
    this.keyVersions[keyNo] = plain[16];
    return this._secureOut(null, 'mac');
  }
}
