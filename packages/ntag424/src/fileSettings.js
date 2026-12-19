// File settings encoding (NT4H2421Gx §10.7.1 ChangeFileSettings / §10.7.2 GetFileSettings).
import { le24, readLe24 } from './crypto.js';

export const ACCESS_FREE = 0xe;
export const ACCESS_NONE = 0xf;

export const CommMode = Object.freeze({ PLAIN: 'plain', MAC: 'mac', FULL: 'full' });
const COMM_BITS = { plain: 0x00, mac: 0x01, full: 0x03 };
const COMM_FROM_BITS = { 0: 'plain', 1: 'mac', 2: 'plain', 3: 'full' };

/** Access rights: 2 bytes, byte0 = RW<<4 | Change, byte1 = Read<<4 | Write. */
export function encodeAccessRights({ read, write, readWrite, change }) {
  return Buffer.from([((readWrite & 0xf) << 4) | (change & 0xf), ((read & 0xf) << 4) | (write & 0xf)]);
}

export function decodeAccessRights(b0, b1) {
  return { readWrite: b0 >> 4, change: b0 & 0xf, read: b1 >> 4, write: b1 & 0xf };
}

/**
 * Build the ChangeFileSettings data:
 *   FileOption || AccessRights(2) || [SDMOptions || SDMAccessRights(2) || offsets...]
 * SDMAccessRights: byte0 = RFU(F)<<4 | SDMCtrRet, byte1 = SDMMetaRead<<4 | SDMFileRead.
 */
export function buildFileSettings({
  commMode = 'plain',
  access = { read: ACCESS_FREE, write: ACCESS_FREE, readWrite: ACCESS_FREE, change: 0 },
  sdm = null,
}) {
  const parts = [];
  let fileOption = COMM_BITS[commMode];
  if (fileOption === undefined) throw new RangeError(`unknown comm mode ${commMode}`);
  if (sdm) fileOption |= 0x40;
  parts.push(Buffer.from([fileOption]), encodeAccessRights(access));
  if (sdm) {
    const {
      uidMirror = true,
      ctrMirror = true,
      ctrLimit = null,
      encFileData = null,
      metaRead,
      fileRead,
      ctrRet = ACCESS_NONE,
    } = sdm;
    let opts = 0x01; // ASCII encoding (mandatory)
    if (uidMirror) opts |= 0x80;
    if (ctrMirror) opts |= 0x40;
    if (ctrLimit != null) opts |= 0x20;
    if (encFileData) opts |= 0x10;
    parts.push(Buffer.from([opts, 0xf0 | (ctrRet & 0xf), ((metaRead & 0xf) << 4) | (fileRead & 0xf)]));
    if (metaRead === ACCESS_FREE) {
      if (uidMirror) parts.push(le24(sdm.uidOffset));
      if (ctrMirror) parts.push(le24(sdm.ctrOffset));
    } else if (metaRead <= 4) {
      parts.push(le24(sdm.piccOffset));
    }
    if (fileRead !== ACCESS_NONE) {
      parts.push(le24(sdm.macInputOffset));
      if (encFileData) parts.push(le24(encFileData.offset), le24(encFileData.length));
      parts.push(le24(sdm.macOffset));
    }
    if (ctrLimit != null) parts.push(le24(ctrLimit));
  }
  return Buffer.concat(parts);
}

/** Convenience: settings for the TRUTAG SUN link on file 02. */
export function sunFileSettings({ piccOffset, macInputOffset, macOffset, metaReadKey = 1, fileReadKey = 2, locked = false }) {
  return buildFileSettings({
    commMode: 'plain',
    access: locked
      ? { read: ACCESS_FREE, write: 0, readWrite: 0, change: 0 }
      : { read: ACCESS_FREE, write: ACCESS_FREE, readWrite: ACCESS_FREE, change: 0 },
    sdm: { metaRead: metaReadKey, fileRead: fileReadKey, piccOffset, macInputOffset, macOffset },
  });
}

function parseSdm(buf, pos) {
  const take3 = () => {
    if (pos + 3 > buf.length) throw new RangeError('file settings truncated');
    const v = readLe24(buf, pos);
    pos += 3;
    return v;
  };
  if (pos + 3 > buf.length) throw new RangeError('file settings truncated');
  const opts = buf[pos];
  const sdm = {
    options: opts,
    uidMirror: (opts & 0x80) !== 0,
    ctrMirror: (opts & 0x40) !== 0,
    ctrLimitEnabled: (opts & 0x20) !== 0,
    encFileData: (opts & 0x10) !== 0,
    ascii: (opts & 0x01) !== 0,
    ctrRet: buf[pos + 1] & 0x0f,
    metaRead: buf[pos + 2] >> 4,
    fileRead: buf[pos + 2] & 0x0f,
  };
  pos += 3;
  if (sdm.metaRead === ACCESS_FREE) {
    if (sdm.uidMirror) sdm.uidOffset = take3();
    if (sdm.ctrMirror) sdm.ctrOffset = take3();
  } else if (sdm.metaRead <= 4) {
    sdm.piccOffset = take3();
  }
  if (sdm.fileRead !== ACCESS_NONE) {
    sdm.macInputOffset = take3();
    if (sdm.encFileData) {
      sdm.encOffset = take3();
      sdm.encLength = take3();
    }
    sdm.macOffset = take3();
  }
  if (sdm.ctrLimitEnabled) sdm.ctrLimit = take3();
  return { sdm, pos };
}

/** Parse ChangeFileSettings data (FileOption || AccessRights || [SDM...]). */
export function parseChangeFileSettings(buf) {
  if (buf.length < 3) throw new RangeError('file settings truncated');
  const fileOption = buf[0];
  const settings = {
    fileOption,
    commMode: COMM_FROM_BITS[fileOption & 0x03],
    access: decodeAccessRights(buf[1], buf[2]),
    sdmEnabled: (fileOption & 0x40) !== 0,
    sdm: null,
  };
  let pos = 3;
  if (settings.sdmEnabled) {
    const r = parseSdm(buf, pos);
    settings.sdm = r.sdm;
    pos = r.pos;
  }
  if (pos !== buf.length) throw new RangeError('unexpected trailing bytes in file settings');
  return settings;
}

/** Parse a GetFileSettings response (FileType || FileOption || AccessRights || FileSize || [SDM...]). */
export function parseGetFileSettings(buf) {
  if (buf.length < 7) throw new RangeError('file settings truncated');
  const fileType = buf[0];
  const fileOption = buf[1];
  const settings = {
    fileType,
    fileOption,
    commMode: COMM_FROM_BITS[fileOption & 0x03],
    access: decodeAccessRights(buf[2], buf[3]),
    fileSize: readLe24(buf, 4),
    sdmEnabled: (fileOption & 0x40) !== 0,
    sdm: null,
    raw: Buffer.from(buf),
  };
  if (settings.sdmEnabled) settings.sdm = parseSdm(buf, 7).sdm;
  return settings;
}

/** Encode GetFileSettings response from a parsed ChangeFileSettings structure + type/size. */
export function encodeGetFileSettings(fileType, fileSize, changeSettingsBytes) {
  return Buffer.concat([Buffer.from([fileType]), changeSettingsBytes.subarray(0, 3), le24(fileSize), changeSettingsBytes.subarray(3)]);
}
