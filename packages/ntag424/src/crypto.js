// Low-level AES / CMAC primitives used by NTAG 424 DNA (pure node:crypto).
import { createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto';

export const ZERO_IV = Buffer.alloc(16);

function assertKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 16) throw new TypeError('AES-128 key must be a 16-byte Buffer');
}

export function aesEcbEncrypt(key, data) {
  assertKey(key);
  const c = createCipheriv('aes-128-ecb', key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
}

export function aesEcbDecrypt(key, data) {
  assertKey(key);
  const d = createDecipheriv('aes-128-ecb', key, null);
  d.setAutoPadding(false);
  return Buffer.concat([d.update(data), d.final()]);
}

export function aesCbcEncrypt(key, iv, data) {
  assertKey(key);
  const c = createCipheriv('aes-128-cbc', key, iv);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(data), c.final()]);
}

export function aesCbcDecrypt(key, iv, data) {
  assertKey(key);
  const d = createDecipheriv('aes-128-cbc', key, iv);
  d.setAutoPadding(false);
  return Buffer.concat([d.update(data), d.final()]);
}

function shiftLeft1(buf) {
  const out = Buffer.alloc(buf.length);
  for (let i = 0; i < buf.length; i++) {
    out[i] = ((buf[i] << 1) & 0xff) | (i + 1 < buf.length ? buf[i + 1] >> 7 : 0);
  }
  return out;
}

/** RFC 4493 subkeys K1, K2. */
export function cmacSubkeys(key) {
  const L = aesEcbEncrypt(key, Buffer.alloc(16));
  const K1 = shiftLeft1(L);
  if (L[0] & 0x80) K1[15] ^= 0x87;
  const K2 = shiftLeft1(K1);
  if (K1[0] & 0x80) K2[15] ^= 0x87;
  L.fill(0);
  return { K1, K2 };
}

/** ISO/IEC 9797-1 padding method 2: 0x80 then zeros up to a multiple of `block` (always adds at least one byte). */
export function padIso9797M2(data, block = 16) {
  const len = (Math.floor(data.length / block) + 1) * block;
  const out = Buffer.alloc(len);
  data.copy(out);
  out[data.length] = 0x80;
  return out;
}

/** Remove ISO/IEC 9797-1 method 2 padding; returns null when the padding is malformed. */
export function unpadIso9797M2(data) {
  let i = data.length - 1;
  while (i >= 0 && data[i] === 0x00) i--;
  if (i < 0 || data[i] !== 0x80) return null;
  return data.subarray(0, i);
}

function cbcMacWithLastBlockKey(key, blocks, lastSubkey) {
  // blocks: Buffer whose length is a positive multiple of 16, last block XORed with subkey
  const m = Buffer.from(blocks);
  const off = m.length - 16;
  for (let i = 0; i < 16; i++) m[off + i] ^= lastSubkey[i];
  const enc = aesCbcEncrypt(key, ZERO_IV, m);
  const mac = Buffer.from(enc.subarray(enc.length - 16));
  m.fill(0);
  enc.fill(0);
  return mac;
}

/** AES-CMAC (RFC 4493). Returns the full 16-byte tag. */
export function aesCmac(key, msg = Buffer.alloc(0)) {
  assertKey(key);
  const { K1, K2 } = cmacSubkeys(key);
  const complete = msg.length > 0 && msg.length % 16 === 0;
  // for an incomplete (or empty) message, method-2 padding gives exactly ceil(len/16)*16 bytes (16 for empty)
  const blocks = complete ? msg : padIso9797M2(msg);
  const mac = cbcMacWithLastBlockKey(key, blocks, complete ? K1 : K2);
  K1.fill(0);
  K2.fill(0);
  return mac;
}

/** NTAG "MACt" truncation: the even-numbered bytes in NXP's 1-based notation = indices 1,3,5,...,15. */
export function truncMac(mac16) {
  const out = Buffer.alloc(8);
  for (let i = 0; i < 8; i++) out[i] = mac16[2 * i + 1];
  return out;
}

export function safeEqual(a, b) {
  if (!Buffer.isBuffer(a) || !Buffer.isBuffer(b) || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** AN10922 AES-128 diversification core: CMAC(K, 0x01 || divInput) with explicit 32-byte padding (K2 if padded, else K1). */
export function an10922Diversify(rootKey, divInput) {
  assertKey(rootKey);
  if (!Buffer.isBuffer(divInput) || divInput.length < 1 || divInput.length > 31) {
    throw new RangeError('AN10922 diversification input must be 1..31 bytes');
  }
  const m = Buffer.concat([Buffer.from([0x01]), divInput]);
  const { K1, K2 } = cmacSubkeys(rootKey);
  let out;
  if (m.length === 32) {
    out = cbcMacWithLastBlockKey(rootKey, m, K1);
  } else {
    const padded = Buffer.alloc(32);
    m.copy(padded);
    padded[m.length] = 0x80;
    out = cbcMacWithLastBlockKey(rootKey, padded, K2);
    padded.fill(0);
  }
  m.fill(0);
  K1.fill(0);
  K2.fill(0);
  return out;
}

/** Default AN10922 "system identifier" appended to the diversification input. */
export const DEFAULT_SYSTEM_ID = Buffer.from('TRUTAG', 'ascii');

/**
 * Per-tag key diversification (NXP AN10922, AES-128):
 *   divInput = UID (7 bytes) || keyNo (1 byte) || systemId (default ASCII "TRUTAG")
 *   key      = CMAC(rootKey, 0x01 || divInput, padded to 32 bytes with 0x80 00.., last block XOR K2)
 */
export function diversifyKey(rootKey, uid, keyNo, systemId = DEFAULT_SYSTEM_ID) {
  if (typeof uid === 'string') uid = Buffer.from(uid, 'hex');
  if (!Buffer.isBuffer(uid) || uid.length !== 7) throw new RangeError('UID must be 7 bytes');
  if (!Number.isInteger(keyNo) || keyNo < 0 || keyNo > 255) throw new RangeError('keyNo must be 0..255');
  const div = Buffer.concat([uid, Buffer.from([keyNo]), systemId]);
  try {
    return an10922Diversify(rootKey, div);
  } finally {
    div.fill(0);
  }
}

/** JAMCRC / NXP "CRC32NK": CRC-32 (poly 0xEDB88320, init 0xFFFFFFFF) without the final XOR, little-endian. */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32nk(data) {
  let crc = 0xffffffff;
  for (const b of data) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(4);
  out.writeUInt32LE(crc >>> 0);
  return out;
}

export function xor(a, b) {
  const out = Buffer.alloc(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] ^ b[i];
  return out;
}

export function rotl1(buf) {
  return Buffer.concat([buf.subarray(1), buf.subarray(0, 1)]);
}

export function le16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n & 0xffff);
  return b;
}

export function le24(n) {
  const b = Buffer.alloc(3);
  b.writeUIntLE(n & 0xffffff, 0, 3);
  return b;
}

export function readLe24(buf, pos) {
  return buf.readUIntLE(pos, 3);
}
