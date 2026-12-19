'use strict';

// Friendly reader error. `code` is what the engine reacts to:
//   reader_lost   – reader unplugged / PC/SC service gone
//   card_removed  – tag moved off the reader or stopped answering
//   no_card       – nothing on the reader when we tried to connect
//   busy          – another program holds the reader
//   reader_error  – anything else
class ReaderError extends Error {
  constructor(code, message, scard) {
    super(message || code);
    this.name = 'ReaderError';
    this.code = code;
    if (scard !== undefined) this.scard = scard;
  }
}

const SCARD = {
  S_SUCCESS: 0x00000000,
  E_CANCELLED: 0x80100002,
  E_INVALID_HANDLE: 0x80100003,
  E_INVALID_PARAMETER: 0x80100004,
  E_INSUFFICIENT_BUFFER: 0x80100008,
  E_UNKNOWN_READER: 0x80100009,
  E_TIMEOUT: 0x8010000A,
  E_SHARING_VIOLATION: 0x8010000B,
  E_NO_SMARTCARD: 0x8010000C,
  E_PROTO_MISMATCH: 0x8010000F,
  E_NOT_TRANSACTED: 0x80100016,
  E_READER_UNAVAILABLE: 0x80100017,
  E_NO_SERVICE: 0x8010001D,
  E_SERVICE_STOPPED: 0x8010001E,
  E_NO_READERS_AVAILABLE: 0x8010002E,
  W_UNRESPONSIVE_CARD: 0x80100066,
  W_UNPOWERED_CARD: 0x80100067,
  W_RESET_CARD: 0x80100068,
  W_REMOVED_CARD: 0x80100069,
};

const NAMES = Object.fromEntries(Object.entries(SCARD).map(([k, v]) => [v, 'SCARD_' + k]));

const LOST = new Set([
  SCARD.E_UNKNOWN_READER, SCARD.E_READER_UNAVAILABLE, SCARD.E_NO_SERVICE,
  SCARD.E_SERVICE_STOPPED, SCARD.E_NO_READERS_AVAILABLE, SCARD.E_INVALID_HANDLE,
]);
const CARD = new Set([
  SCARD.E_NO_SMARTCARD, SCARD.W_REMOVED_CARD, SCARD.W_UNRESPONSIVE_CARD,
  SCARD.W_UNPOWERED_CARD, SCARD.W_RESET_CARD, SCARD.E_NOT_TRANSACTED, SCARD.E_PROTO_MISMATCH,
]);

function scardHex(rc) {
  return '0x' + (rc >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function fromScard(rc, op) {
  const u = rc >>> 0;
  const name = NAMES[u] || scardHex(u);
  const where = op ? `${op}: ` : '';
  if (LOST.has(u)) return new ReaderError('reader_lost', `${where}reader not found (${name})`, name);
  if (u === SCARD.E_NO_SMARTCARD) return new ReaderError('no_card', `${where}no tag on the reader (${name})`, name);
  if (CARD.has(u)) return new ReaderError('card_removed', `${where}the tag moved or stopped answering (${name})`, name);
  if (u === SCARD.E_SHARING_VIOLATION) return new ReaderError('busy', `${where}another program is using the reader (${name})`, name);
  return new ReaderError('reader_error', `${where}reader error (${name})`, name);
}

module.exports = { ReaderError, SCARD, fromScard, scardHex };
