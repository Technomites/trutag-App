// Secure Dynamic Messaging (SUN) helpers - NT4H2421Gx §9.3, AN12196 §3.
import { aesCmac, aesEcbDecrypt, aesEcbEncrypt, truncMac, safeEqual, le24 } from './crypto.js';

const HEX32 = /^[0-9a-fA-F]{32}$/;
const HEX16 = /^[0-9a-fA-F]{16}$/;
const HEX14 = /^[0-9a-fA-F]{14}$/;

/** PICCDataTag for "UID mirrored + SDMReadCtr mirrored + UID length 7". */
export const PICC_DATA_TAG = 0xc7;

/**
 * Decrypt the SDM encrypted PICCData (AES-128-CBC, zero IV, one block = ECB) with the SDM meta-read key.
 * Layout: PICCDataTag(1) || UID(7) || SDMReadCtr(3, LSB first) || random padding(5).
 */
export function decryptPiccData(k1, piccHex) {
  if (typeof piccHex !== 'string' || !HEX32.test(piccHex)) return null;
  if (!Buffer.isBuffer(k1) || k1.length !== 16) return null;
  const plain = aesEcbDecrypt(k1, Buffer.from(piccHex, 'hex'));
  try {
    if (plain[0] !== PICC_DATA_TAG) return null;
    const uid = plain.subarray(1, 8).toString('hex').toUpperCase();
    const counter = plain.readUIntLE(8, 3);
    return { uid, counter };
  } finally {
    plain.fill(0);
  }
}

/** Build + encrypt PICCData (used by the simulator). */
export function encryptPiccData(k1, uid, counter, randomPad) {
  const uidBuf = typeof uid === 'string' ? Buffer.from(uid, 'hex') : uid;
  const block = Buffer.concat([Buffer.from([PICC_DATA_TAG]), uidBuf, le24(counter), randomPad.subarray(0, 5)]);
  const out = aesEcbEncrypt(k1, block);
  block.fill(0);
  return out;
}

function sv(prefix, uid, counter) {
  const uidBuf = typeof uid === 'string' ? Buffer.from(uid, 'hex') : uid;
  if (uidBuf.length !== 7) throw new RangeError('UID must be 7 bytes');
  // SV = prefix(2) || 00 01 00 80 || UID || SDMReadCtr (both mirrored) -> exactly 16 bytes
  return Buffer.concat([Buffer.from(prefix), Buffer.from([0x00, 0x01, 0x00, 0x80]), uidBuf, le24(counter)]);
}

/**
 * SDM session keys (AN12196 §3.3 / §3.4, UID + counter mirroring):
 *   SV1 = C3 3C 00 01 00 80 || UID || SDMReadCtr  -> KSesSDMFileReadENC = CMAC(KSDMFileRead, SV1)
 *   SV2 = 3C C3 00 01 00 80 || UID || SDMReadCtr  -> KSesSDMFileReadMAC = CMAC(KSDMFileRead, SV2)
 */
export function sdmSessionKeys(fileReadKey, uid, counter) {
  const sv1 = sv([0xc3, 0x3c], uid, counter);
  const sv2 = sv([0x3c, 0xc3], uid, counter);
  const encKey = aesCmac(fileReadKey, sv1);
  const macKey = aesCmac(fileReadKey, sv2);
  sv1.fill(0);
  sv2.fill(0);
  return { macKey, encKey };
}

/** Compute the 8-byte SDMMAC for the given dynamic MAC input (ASCII bytes between SDMMACInputOffset and SDMMACOffset). */
export function sunCmac({ fileReadKey, uid, counter, macInput = Buffer.alloc(0) }) {
  const { macKey, encKey } = sdmSessionKeys(fileReadKey, uid, counter);
  encKey.fill(0);
  const full = aesCmac(macKey, macInput);
  macKey.fill(0);
  const t = truncMac(full);
  full.fill(0);
  return t;
}

/** Verify the SDMMAC from the URL (constant-time compare). */
export function verifySunCmac({ fileReadKey, uid, counter, cmacHex, macInput = Buffer.alloc(0) }) {
  if (typeof cmacHex !== 'string' || !HEX16.test(cmacHex)) return false;
  if (typeof uid !== 'string' || !HEX14.test(uid)) return false;
  if (!Number.isInteger(counter) || counter < 0 || counter > 0xffffff) return false;
  if (!Buffer.isBuffer(fileReadKey) || fileReadKey.length !== 16) return false;
  const expected = sunCmac({ fileReadKey, uid, counter, macInput });
  return safeEqual(expected, Buffer.from(cmacHex, 'hex'));
}
