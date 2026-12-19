// NDEF URI record building / parsing for the NTAG 424 DNA NDEF file (file 02, 256 bytes).

export const NDEF_FILE_SIZE = 256;

// NFC Forum URI RTD prefix codes (longest match first).
const URI_PREFIXES = [
  ['https://www.', 0x02],
  ['http://www.', 0x01],
  ['https://', 0x04],
  ['http://', 0x03],
];
const PREFIX_BY_CODE = new Map([[0x00, ''], ...URI_PREFIXES.map(([p, c]) => [c, p])]);

// NLEN(2) + record header(1) + type length(1) + payload length(1, short record) + type 'U'(1) + URI prefix code(1)
const URI_TEXT_START = 7;

/**
 * Build the NDEF file content for `<baseUrl>?picc=<32 zeros>&cmac=<16 zeros>` and the SDM offsets
 * (relative to the start of the file) the tag needs for mirroring.
 * MAC input offset == MAC offset, i.e. the SDMMAC is computed over an empty input.
 */
export function sunUrlTemplate(baseUrl) {
  if (typeof baseUrl !== 'string' || !/^https?:\/\//i.test(baseUrl)) {
    throw new TypeError('baseUrl must start with http:// or https://');
  }
  const sep = baseUrl.includes('?') ? '&' : '?';
  const url = `${baseUrl}${sep}picc=${'0'.repeat(32)}&cmac=${'0'.repeat(16)}`;
  if (!/^[\x21-\x7e]+$/.test(url)) throw new TypeError('baseUrl must be printable ASCII without spaces');
  const lower = url.toLowerCase();
  const [prefix, code] = URI_PREFIXES.find(([p]) => lower.startsWith(p));
  const rest = url.slice(prefix.length);
  const payload = Buffer.concat([Buffer.from([code]), Buffer.from(rest, 'ascii')]);
  if (payload.length > 255) throw new RangeError('URL too long for a short NDEF record');
  const record = Buffer.concat([Buffer.from([0xd1, 0x01, payload.length, 0x55]), payload]);
  const nlen = Buffer.alloc(2);
  nlen.writeUInt16BE(record.length);
  const ndef = Buffer.concat([nlen, record]);
  if (ndef.length > NDEF_FILE_SIZE) throw new RangeError('NDEF message does not fit the 256-byte NDEF file');
  const piccOffset = URI_TEXT_START + rest.lastIndexOf('picc=') + 5;
  const macOffset = URI_TEXT_START + rest.lastIndexOf('cmac=') + 5;
  return { url, piccOffset, macOffset, macInputOffset: macOffset, ndef };
}

/** Parse the first NDEF URI record of an NDEF file image (NLEN-prefixed). Returns the URL or null. */
export function parseNdefUri(file) {
  if (!Buffer.isBuffer(file) || file.length < 7) return null;
  const nlen = file.readUInt16BE(0);
  if (nlen < 5 || 2 + nlen > file.length) return null;
  const msg = file.subarray(2, 2 + nlen);
  const hdr = msg[0];
  const sr = (hdr & 0x10) !== 0;
  const il = (hdr & 0x08) !== 0;
  if ((hdr & 0x07) !== 0x01) return null; // TNF well-known
  const typeLen = msg[1];
  let pos = 2;
  let payloadLen;
  if (sr) {
    payloadLen = msg[pos];
    pos += 1;
  } else {
    if (msg.length < pos + 4) return null;
    payloadLen = msg.readUInt32BE(pos);
    pos += 4;
  }
  const idLen = il ? msg[pos++] : 0;
  const type = msg.subarray(pos, pos + typeLen).toString('ascii');
  pos += typeLen + idLen;
  if (type !== 'U' || pos + payloadLen > msg.length || payloadLen < 1) return null;
  const payload = msg.subarray(pos, pos + payloadLen);
  const prefix = PREFIX_BY_CODE.get(payload[0]);
  if (prefix === undefined) return null;
  return prefix + payload.subarray(1).toString('utf8');
}

/** Extract `picc` and `cmac` query parameters from a tag URL. */
export function parseSunUrl(url) {
  try {
    const u = new URL(url);
    const picc = u.searchParams.get('picc');
    const cmac = u.searchParams.get('cmac');
    if (!picc || !cmac) return null;
    return { picc, cmac, base: `${u.origin}${u.pathname}` };
  } catch {
    return null;
  }
}
