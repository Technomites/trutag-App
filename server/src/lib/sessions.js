// Server-side sessions for every realm. The cookie / bearer value is random; only its SHA-256 is stored.
import { q, one } from '../db.js';
import { randomToken, sha256 } from './security.js';
import { clientInfo, cookies, cookieOpts, COOKIE, HttpError } from './http.js';

export async function createSession(req, { realm, user_id = null, staff_id = null, client_id = null, station_id = null, staff_access = false, restricted = null, hours = 8 }) {
  const token = randomToken();
  const { ip, device } = clientInfo(req);
  const expires = new Date(Date.now() + hours * 3600_000);
  await q(
    `INSERT INTO session (token_hash, realm, user_id, staff_id, client_id, station_id, staff_access, restricted, device, ip, expires_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [sha256(token), realm, user_id, staff_id, client_id, station_id, staff_access ? 1 : 0, restricted, device, ip, expires],
  );
  return { token, expires };
}

/** Returns the session row or null. Marks activity at most once a minute. */
export async function loadSession(realm, token) {
  if (!token) return null;
  const s = await one('SELECT * FROM session WHERE token_hash = ? AND realm = ?', [sha256(token), realm]);
  if (!s) return null;
  if (new Date(s.expires_at) <= new Date()) {
    await q('DELETE FROM session WHERE id = ?', [s.id]);
    return { expired: true };
  }
  if (Date.now() - new Date(s.last_active_at).getTime() > 60_000) {
    await q('UPDATE session SET last_active_at = NOW(3) WHERE id = ?', [s.id]);
  }
  return s;
}

export const deleteSessionByToken = (token) => q('DELETE FROM session WHERE token_hash = ?', [sha256(token || '')]);

/** Sign a person out everywhere (optionally keeping one session). */
export async function endSessions({ user_id, staff_id, exceptId = null, realm = null }) {
  const where = [], args = [];
  if (user_id) { where.push('user_id = ?'); args.push(user_id); }
  if (staff_id) { where.push('staff_id = ?'); args.push(staff_id); }
  if (exceptId) { where.push('id <> ?'); args.push(exceptId); }
  if (realm) { where.push('realm = ?'); args.push(realm); }
  if (!where.length) return;
  await q(`DELETE FROM session WHERE ${where.join(' AND ')}`, args);
}

// ---- pending sign-in (between password and the last step) ----
export async function createPending(res, realm, { user_id = null, staff_id = null, step, next_path = null, pending_totp_enc = null }) {
  const token = randomToken();
  await q(
    `INSERT INTO auth_pending (token_hash, realm, user_id, staff_id, step, pending_totp_enc, next_path, expires_at)
     VALUES (?,?,?,?,?,?,?, DATE_ADD(NOW(3), INTERVAL 15 MINUTE))`,
    [sha256(token), realm, user_id, staff_id, step, pending_totp_enc, next_path],
  );
  res.cookie(realm === 'console' ? COOKIE.consolePending : COOKIE.clientPending, token, cookieOpts(15 * 60_000));
  return token;
}
export async function loadPending(req, realm) {
  const token = cookies(req)[realm === 'console' ? COOKIE.consolePending : COOKIE.clientPending];
  if (!token) return null;
  const p = await one('SELECT * FROM auth_pending WHERE token_hash = ? AND realm = ? AND expires_at > NOW(3)', [sha256(token), realm]);
  return p;
}
export const updatePending = (id, fields) => {
  const keys = Object.keys(fields);
  return q(`UPDATE auth_pending SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => fields[k]), id]);
};
export async function clearPending(res, realm, id) {
  if (id) await q('DELETE FROM auth_pending WHERE id = ?', [id]);
  res.clearCookie(realm === 'console' ? COOKIE.consolePending : COOKIE.clientPending, cookieOpts());
}

export function requirePending(step) {
  return async (req, _res, next) => {
    const realm = req.baseUrl.startsWith('/console') ? 'console' : 'client';
    const p = await loadPending(req, realm);
    const steps = Array.isArray(step) ? step : [step];
    if (!p || !steps.includes(p.step)) {
      return next(new HttpError(401, 'unauthenticated', 'Your sign-in timed out. Start again.'));
    }
    req.pending = p;
    next();
  };
}
