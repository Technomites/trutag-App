// NTAG 424 DNA APDU layer (PCD side) with EV2 secure messaging.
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
  safeEqual,
} from './crypto.js';
import { Ntag424Error, swText, ev2SessionKeys, ivCommand, ivResponse, macCommand, macResponse } from './ev2.js';
import { parseGetFileSettings } from './fileSettings.js';

export const NDEF_APP_DF_NAME = Buffer.from('D2760000850101', 'hex');
const CHUNK = 128;

const INS = {
  AUTH_EV2_FIRST: 0x71,
  ADDITIONAL_FRAME: 0xaf,
  GET_VERSION: 0x60,
  READ_DATA: 0xad,
  WRITE_DATA: 0x8d,
  GET_FILE_SETTINGS: 0xf5,
  CHANGE_FILE_SETTINGS: 0x5f,
  CHANGE_KEY: 0xc4,
  GET_CARD_UID: 0x51,
};

function wrapNative(ins, data = Buffer.alloc(0)) {
  if (data.length > 255) throw new RangeError('APDU data too long');
  return data.length
    ? Buffer.concat([Buffer.from([0x90, ins, 0x00, 0x00, data.length]), data, Buffer.from([0x00])])
    : Buffer.from([0x90, ins, 0x00, 0x00, 0x00]);
}

function toKey(k, name = 'key') {
  if (typeof k === 'string') k = Buffer.from(k, 'hex');
  if (!Buffer.isBuffer(k) || k.length !== 16) throw new TypeError(`${name} must be 16 bytes`);
  return k;
}

export class Ntag424 {
  /** @param {(apdu: Buffer) => Promise<Buffer>} transceive */
  constructor(transceive) {
    if (typeof transceive !== 'function') throw new TypeError('transceive must be a function');
    this._tx = transceive;
    this.session = null;
  }

  get authenticated() {
    return this.session != null;
  }

  _dropSession() {
    if (this.session) {
      this.session.encKey.fill(0);
      this.session.macKey.fill(0);
    }
    this.session = null;
  }

  async _raw(apdu) {
    const r = await this._tx(apdu);
    if (!Buffer.isBuffer(r) && !(r instanceof Uint8Array)) throw new Ntag424Error('Reader returned no data', { code: 'bad_response' });
    const res = Buffer.from(r);
    if (res.length < 2) throw new Ntag424Error('Reader response too short', { code: 'bad_response' });
    return { data: res.subarray(0, res.length - 2), sw: res.readUInt16BE(res.length - 2) };
  }

  _fail(what, sw) {
    this._dropSession();
    return new Ntag424Error(`${what} failed: ${swText(sw)}`, { sw, code: sw === 0x91ae ? 'auth_failed' : 'status' });
  }

  /**
   * Send one native command. mode: 'plain' | 'mac' | 'full'.
   * In an authenticated session CmdCtr is incremented for every command/response pair.
   */
  async _command(ins, { header = Buffer.alloc(0), data = Buffer.alloc(0), mode = 'plain', name = 'Command', noRespMac = false } = {}) {
    const s = this.session;
    if (mode !== 'plain' && !s) throw new Ntag424Error(`${name} needs an authenticated session`, { code: 'not_authenticated' });
    let payload;
    if (mode === 'plain') {
      payload = Buffer.concat([header, data]);
    } else {
      let body = data;
      if (mode === 'full' && data.length) {
        const padded = padIso9797M2(data);
        body = aesCbcEncrypt(s.encKey, ivCommand(s.encKey, s.ti, s.ctr), padded);
        padded.fill(0);
      }
      const mac = macCommand(s.macKey, ins, s.ctr, s.ti, header, body);
      payload = Buffer.concat([header, body, mac]);
    }
    const { data: resp, sw } = await this._raw(wrapNative(ins, payload));
    if (sw !== 0x9100) throw this._fail(name, sw);
    if (!s) return resp;
    s.ctr = (s.ctr + 1) & 0xffff;
    if (noRespMac) {
      this._dropSession();
      return resp;
    }
    if (mode === 'plain') return resp;
    if (resp.length < 8) throw this._badMac(name);
    const body = resp.subarray(0, resp.length - 8);
    const mac = resp.subarray(resp.length - 8);
    if (!safeEqual(mac, macResponse(s.macKey, 0x00, s.ctr, s.ti, body))) throw this._badMac(name);
    if (mode === 'full' && body.length) {
      if (body.length % 16) throw this._badMac(name);
      const dec = aesCbcDecrypt(s.encKey, ivResponse(s.encKey, s.ti, s.ctr), body);
      const plain = unpadIso9797M2(dec);
      if (!plain) throw new Ntag424Error(`${name}: bad response padding`, { code: 'bad_response' });
      return Buffer.from(plain);
    }
    return body;
  }

  _badMac(name) {
    this._dropSession();
    return new Ntag424Error(`${name}: response MAC did not verify`, { code: 'mac_mismatch' });
  }

  /** ISO SELECT of the NDEF application (DF name D2760000850101). Resets authentication. */
  async selectApplication() {
    this._dropSession();
    const apdu = Buffer.concat([Buffer.from([0x00, 0xa4, 0x04, 0x0c, NDEF_APP_DF_NAME.length]), NDEF_APP_DF_NAME, Buffer.from([0x00])]);
    const { sw } = await this._raw(apdu);
    if (sw !== 0x9000) throw new Ntag424Error(`Select application failed: ${swText(sw)}`, { sw, code: 'status' });
  }

  /** UID via the PC/SC reader pseudo-APDU FF CA 00 00 00; falls back to authenticated GetCardUID. Returns 14 upper hex. */
  async getUid() {
    try {
      const { data, sw } = await this._raw(Buffer.from([0xff, 0xca, 0x00, 0x00, 0x00]));
      if (sw === 0x9000 && data.length === 7) return data.toString('hex').toUpperCase();
    } catch (e) {
      if (!this.session) throw e;
    }
    if (!this.session) throw new Ntag424Error('Could not read the tag UID', { code: 'uid_unavailable' });
    const uid = await this.getCardUid();
    return uid.toString('hex').toUpperCase();
  }

  /** GetCardUID (0x51), CommMode.Full, needs authentication. */
  async getCardUid() {
    const uid = await this._command(INS.GET_CARD_UID, { mode: 'full', name: 'GetCardUID' });
    if (uid.length !== 7) throw new Ntag424Error('GetCardUID returned an unexpected length', { code: 'bad_response' });
    return uid;
  }

  /** AuthenticateEV2First with key `keyNo`. */
  async authenticateEV2First(keyNo, key) {
    key = toKey(key);
    this._dropSession();
    const r1 = await this._raw(wrapNative(INS.AUTH_EV2_FIRST, Buffer.from([keyNo, 0x00])));
    if (r1.sw !== 0x91af || r1.data.length !== 16) throw this._fail('Authenticate', r1.sw === 0x91af ? 0x917e : r1.sw);
    const rndB = aesCbcDecrypt(key, ZERO_IV, r1.data);
    const rndA = randomBytes(16);
    const part2 = aesCbcEncrypt(key, ZERO_IV, Buffer.concat([rndA, rotl1(rndB)]));
    const r2 = await this._raw(wrapNative(INS.ADDITIONAL_FRAME, part2));
    if (r2.sw !== 0x9100 || r2.data.length !== 32) throw this._fail('Authenticate', r2.sw === 0x9100 ? 0x917e : r2.sw);
    const dec = aesCbcDecrypt(key, ZERO_IV, r2.data);
    const ti = Buffer.from(dec.subarray(0, 4));
    if (!safeEqual(dec.subarray(4, 20), rotl1(rndA))) {
      throw new Ntag424Error('Authenticate failed: tag answered with a wrong RndA', { code: 'auth_failed' });
    }
    const { encKey, macKey } = ev2SessionKeys(key, rndA, rndB);
    rndA.fill(0);
    rndB.fill(0);
    dec.fill(0);
    this.session = { keyNo, ti, ctr: 0, encKey, macKey };
    return { ti: ti.toString('hex') };
  }

  /** GetVersion (0x60) - 3 frames. Returns parsed info. */
  async getVersion() {
    const s = this.session;
    const first = s ? Buffer.from(macCommand(s.macKey, INS.GET_VERSION, s.ctr, s.ti, Buffer.alloc(0), Buffer.alloc(0))) : Buffer.alloc(0);
    const parts = [];
    let r = await this._raw(wrapNative(INS.GET_VERSION, first));
    while (r.sw === 0x91af) {
      parts.push(r.data);
      r = await this._raw(wrapNative(INS.ADDITIONAL_FRAME));
    }
    if (r.sw !== 0x9100) throw this._fail('GetVersion', r.sw);
    let last = r.data;
    if (s) {
      s.ctr = (s.ctr + 1) & 0xffff;
      const mac = last.subarray(last.length - 8);
      last = last.subarray(0, last.length - 8);
      if (!safeEqual(mac, macResponse(s.macKey, 0x00, s.ctr, s.ti, Buffer.concat([...parts, last])))) throw this._badMac('GetVersion');
    }
    parts.push(last);
    const [hw, sw, prod] = parts;
    if (!hw || !sw || !prod || hw.length < 7 || sw.length < 7 || prod.length < 14) {
      throw new Ntag424Error('GetVersion returned an unexpected format', { code: 'bad_response' });
    }
    return {
      hardware: { vendorId: hw[0], type: hw[1], subType: hw[2], major: hw[3], minor: hw[4], storageSize: hw[5], protocol: hw[6] },
      software: { vendorId: sw[0], type: sw[1], subType: sw[2], major: sw[3], minor: sw[4], storageSize: sw[5], protocol: sw[6] },
      uid: prod.subarray(0, 7).toString('hex').toUpperCase(),
      batchNo: prod.subarray(7, 12).toString('hex').toUpperCase(),
      fabWeek: prod[12],
      fabYear: prod[13],
      raw: Buffer.concat(parts),
    };
  }

  /** ReadData (0xAD). commMode defaults to plain (what file 02 uses). */
  async readData(fileNo, offset, length, commMode = 'plain') {
    if (length === 0) {
      const header = Buffer.concat([Buffer.from([fileNo]), le24(offset), le24(0)]);
      return this._command(INS.READ_DATA, { header, mode: commMode, name: 'ReadData' });
    }
    const out = [];
    for (let done = 0; done < length; ) {
      const n = Math.min(CHUNK, length - done);
      const header = Buffer.concat([Buffer.from([fileNo]), le24(offset + done), le24(n)]);
      const chunk = await this._command(INS.READ_DATA, { header, mode: commMode, name: 'ReadData' });
      if (chunk.length !== n) throw new Ntag424Error('ReadData returned an unexpected length', { code: 'bad_response' });
      out.push(chunk);
      done += n;
    }
    return Buffer.concat(out);
  }

  /** WriteData (0x8D) in chunks of up to 128 bytes. */
  async writeData(fileNo, offset, data, commMode = 'plain') {
    for (let done = 0; done < data.length; ) {
      const n = Math.min(CHUNK, data.length - done);
      const header = Buffer.concat([Buffer.from([fileNo]), le24(offset + done), le24(n)]);
      await this._command(INS.WRITE_DATA, { header, data: data.subarray(done, done + n), mode: commMode, name: 'WriteData' });
      done += n;
    }
  }

  /** GetFileSettings (0xF5): plain when not authenticated, CommMode.MAC when authenticated. */
  async getFileSettings(fileNo) {
    const raw = await this._command(INS.GET_FILE_SETTINGS, {
      header: Buffer.from([fileNo]),
      mode: this.session ? 'mac' : 'plain',
      name: 'GetFileSettings',
    });
    try {
      return parseGetFileSettings(raw);
    } catch (e) {
      throw new Ntag424Error('GetFileSettings returned an unexpected format', { code: 'bad_response', cause: e });
    }
  }

  /** ChangeFileSettings (0x5F), CommMode.Full. settingsBytes = FileOption || AccessRights || [SDM...] (see buildFileSettings). */
  async changeFileSettings(fileNo, settingsBytes) {
    await this._command(INS.CHANGE_FILE_SETTINGS, {
      header: Buffer.from([fileNo]),
      data: settingsBytes,
      mode: 'full',
      name: 'ChangeFileSettings',
    });
  }

  /**
   * ChangeKey (0xC4), CommMode.Full. Must be authenticated with the application master key (key 0).
   * - key being changed == authenticated key: data = NewKey || KeyVer; session ends (no response MAC).
   * - other key: data = (NewKey XOR OldKey) || KeyVer || CRC32NK(NewKey).
   */
  async changeKey(keyNo, oldKey, newKey, keyVersion = 0x00) {
    if (!this.session) throw new Ntag424Error('ChangeKey needs an authenticated session', { code: 'not_authenticated' });
    newKey = toKey(newKey, 'newKey');
    const same = keyNo === this.session.keyNo;
    let data;
    if (same) {
      data = Buffer.concat([newKey, Buffer.from([keyVersion & 0xff])]);
    } else {
      oldKey = toKey(oldKey, 'oldKey');
      data = Buffer.concat([xor(newKey, oldKey), Buffer.from([keyVersion & 0xff]), crc32nk(newKey)]);
    }
    try {
      await this._command(INS.CHANGE_KEY, { header: Buffer.from([keyNo]), data, mode: 'full', name: 'ChangeKey', noRespMac: same });
    } finally {
      data.fill(0);
    }
  }
}
