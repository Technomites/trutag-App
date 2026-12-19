// EV2 secure messaging shared by the PCD (Ntag424) and the simulator (VirtualTag). NT4H2421Gx §9.1.
import { aesCmac, aesEcbEncrypt, truncMac, xor, le16 } from './crypto.js';

export class Ntag424Error extends Error {
  constructor(message, { step = null, sw = null, code = 'tag_error', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'Ntag424Error';
    this.step = step;
    this.sw = sw;
    this.code = code;
  }
}

export const SW_TEXT = {
  0x9000: 'OK',
  0x9100: 'OK',
  0x91af: 'Additional frame',
  0x910e: 'Out of EEPROM / memory',
  0x911c: 'Illegal command code',
  0x911e: 'Integrity error (CRC/MAC)',
  0x9140: 'No such key',
  0x917e: 'Length error',
  0x919d: 'Permission denied',
  0x919e: 'Parameter error',
  0x91a0: 'Application not found',
  0x91ae: 'Authentication error',
  0x91be: 'Boundary error',
  0x91ca: 'Command aborted',
  0x91ee: 'Memory error',
  0x91f0: 'File not found',
  0x6a82: 'File or application not found',
  0x6700: 'Wrong length',
  0x6d00: 'Instruction not supported',
  0x6e00: 'Class not supported',
  0x6f00: 'Unknown error',
};

export function swText(sw) {
  return SW_TEXT[sw] ?? `Status ${sw.toString(16).toUpperCase().padStart(4, '0')}`;
}

/**
 * Session keys after AuthenticateEV2First (§9.1.7):
 *   SV1 = A5 5A 00 01 00 80 || RndA[15..14] || (RndA[13..8] XOR RndB[15..10]) || RndB[9..0] || RndA[7..0]
 *   SV2 = 5A A5 00 01 00 80 || same
 * NXP numbers bytes MSB-first (byte 15 = first byte on the wire).
 */
export function ev2SessionKeys(key, rndA, rndB) {
  const ctx = Buffer.concat([
    rndA.subarray(0, 2),
    xor(rndA.subarray(2, 8), rndB.subarray(0, 6)),
    rndB.subarray(6, 16),
    rndA.subarray(8, 16),
  ]);
  const sv1 = Buffer.concat([Buffer.from([0xa5, 0x5a, 0x00, 0x01, 0x00, 0x80]), ctx]);
  const sv2 = Buffer.concat([Buffer.from([0x5a, 0xa5, 0x00, 0x01, 0x00, 0x80]), ctx]);
  const encKey = aesCmac(key, sv1);
  const macKey = aesCmac(key, sv2);
  ctx.fill(0);
  sv1.fill(0);
  sv2.fill(0);
  return { encKey, macKey };
}

/** IV for command encryption: E(SesAuthENCKey, A5 5A || TI || CmdCtr || 0^8). */
export function ivCommand(encKey, ti, ctr) {
  return aesEcbEncrypt(encKey, Buffer.concat([Buffer.from([0xa5, 0x5a]), ti, le16(ctr), Buffer.alloc(8)]));
}

/** IV for response decryption: E(SesAuthENCKey, 5A A5 || TI || CmdCtr+1 || 0^8) (ctr passed already incremented). */
export function ivResponse(encKey, ti, ctr) {
  return aesEcbEncrypt(encKey, Buffer.concat([Buffer.from([0x5a, 0xa5]), ti, le16(ctr), Buffer.alloc(8)]));
}

/** MACt over Cmd || CmdCtr || TI || CmdHeader || CmdData. */
export function macCommand(macKey, ins, ctr, ti, header, data) {
  return truncMac(aesCmac(macKey, Buffer.concat([Buffer.from([ins]), le16(ctr), ti, header, data])));
}

/** MACt over RC || CmdCtr(+1) || TI || RespData. */
export function macResponse(macKey, rc, ctr, ti, data) {
  return truncMac(aesCmac(macKey, Buffer.concat([Buffer.from([rc]), le16(ctr), ti, data])));
}
