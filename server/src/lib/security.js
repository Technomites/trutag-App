// Passwords (Argon2id), random tokens, secret encryption, TOTP (RFC 6238) and recovery codes.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const argon2 = promisify(crypto.argon2);
// OWASP 2024 minimum for Argon2id: m=19 MiB, t=2, p=1.
const ARGON = { parallelism: 1, tagLength: 32, memory: 19456, passes: 2 };

export async function hashPassword(password) {
  const nonce = crypto.randomBytes(16);
  const tag = await argon2('argon2id', { message: password, nonce, ...ARGON });
  return `$argon2id$v=19$m=${ARGON.memory},t=${ARGON.passes},p=${ARGON.parallelism}$${nonce.toString('base64')}$${tag.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  if (!stored) {
    // Spend the same time for unknown accounts so timing does not reveal them.
    await hashPassword(password);
    return false;
  }
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(stored);
  if (!m) return false;
  const nonce = Buffer.from(m[4], 'base64');
  const expected = Buffer.from(m[5], 'base64');
  const tag = await argon2('argon2id', {
    message: password, nonce, parallelism: Number(m[3]), tagLength: expected.length, memory: Number(m[1]), passes: Number(m[2]),
  });
  return crypto.timingSafeEqual(tag, expected);
}

/** Rule check used by the server and mirrored in the UI checklist. */
export function passwordRules(pw = '') {
  return {
    length: pw.length >= 12,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    number: /[0-9]/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
  };
}
export const passwordOk = (pw) => Object.values(passwordRules(pw)).every(Boolean);

const RULE_NEEDS = {
  length: 'at least 12 characters',
  upper: 'an upper-case letter',
  lower: 'a lower-case letter',
  number: 'a number',
  symbol: 'a symbol, like ! # or @',
};
/**
 * Says which rules the password misses, e.g. "The password needs at least 12 characters and a symbol, like ! # or @".
 * Undefined when every rule is met. Mirrored by web/src/lib/password.ts `passwordProblem`.
 */
export function passwordProblem(pw = '') {
  const r = passwordRules(typeof pw === 'string' ? pw : '');
  const missing = Object.keys(RULE_NEEDS).filter((k) => !r[k]).map((k) => RULE_NEEDS[k]);
  if (!missing.length) return undefined;
  const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}`;
  return `The password needs ${list}`;
}

/** True when pw matches the current hash or one in history (array of hashes). */
export async function usedBefore(pw, currentHash, history) {
  const all = [currentHash, ...(Array.isArray(history) ? history : [])].filter(Boolean);
  for (const h of all) if (await verifyPassword(pw, h)) return true;
  return false;
}
/** New history list after a change: keep the last 5 hashes. */
export const nextHistory = (currentHash, history) =>
  [currentHash, ...(Array.isArray(history) ? history : [])].filter(Boolean).slice(0, 5);

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** Station token: stn_ + 40 url-safe chars. */
export const stationToken = () => 'stn_' + crypto.randomBytes(30).toString('base64url').slice(0, 40);

// ---- secret encryption (TOTP secrets at rest) ----
function secretsKey() {
  const hex = process.env.SECRETS_KEY;
  if (hex && /^[0-9a-f]{64}$/i.test(hex)) return Buffer.from(hex, 'hex');
  if (process.env.NODE_ENV === 'production') throw new Error('SECRETS_KEY must be set (64 hex chars)');
  return crypto.createHash('sha256').update('trutag-dev-secrets-key').digest();
}
export function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secretsKey(), iv);
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${ct.toString('base64url')}.${c.getAuthTag().toString('base64url')}`;
}
export function decryptSecret(enc) {
  if (!enc) return null;
  const [, iv, ct, tag] = enc.split('.');
  const d = crypto.createDecipheriv('aes-256-gcm', secretsKey(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}

// ---- TOTP ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s) {
  const clean = s.replace(/=+$/, '').replace(/\s+/g, '').toUpperCase();
  let bits = 0, value = 0; const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export const newTotpSecret = () => base32Encode(crypto.randomBytes(20));

export function totpAt(secret, counter) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
/** Accepts the current 30 s window and one either side. */
export function verifyTotp(secret, code, now = Date.now()) {
  const c = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return false;
  const t = Math.floor(now / 30000);
  for (const d of [-1, 0, 1]) {
    if (crypto.timingSafeEqual(Buffer.from(totpAt(secret, t + d)), Buffer.from(c))) return true;
  }
  return false;
}
export const otpauthUrl = (secret, account, issuer = 'TRUTAG Signal') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

// ---- recovery codes: 10 one-time codes like "7KQ4-M2XD", stored as sha256 ----
export function newRecoveryCodes() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = Array.from({ length: 10 }, () => {
    const b = crypto.randomBytes(8);
    const s = Array.from(b, (x) => alphabet[x % alphabet.length]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
  return { codes, hashes: codes.map((c) => sha256(c.replace('-', '').toUpperCase())) };
}
/** Returns the remaining hashes if the code matches one, else null. */
export function useRecoveryCode(code, hashes) {
  const h = sha256(String(code || '').replace(/[\s-]/g, '').toUpperCase());
  const list = Array.isArray(hashes) ? hashes : [];
  if (!list.includes(h)) return null;
  return list.filter((x) => x !== h);
}
