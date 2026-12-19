// Session guards for the console and client realms, and the permission check.
import { one } from '../db.js';
import { HttpError, cookies, COOKIE } from './http.js';
import { loadSession } from './sessions.js';
import { loadPermissions, has, ALL, MODULE_LABELS } from './permissions.js';
import { clientAudit } from './audit.js';

/** Console: signed-in, active Super Admin, temporary password already changed. */
export async function requireStaff(req, _res, next) {
  const s = await loadSession('console', cookies(req)[COOKIE.console]);
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  if (s.expired) throw new HttpError(401, 'session_expired', 'Your session ended. Sign in again.');
  if (s.restricted === 'change_password') throw new HttpError(403, 'change_password', 'Change your temporary password first.');
  const staff = await one('SELECT id, name, email, role, status, last_sign_in_at, password_hash, password_history FROM staff WHERE id = ?', [s.staff_id]);
  if (!staff || staff.status !== 'active' || staff.role !== 'super_admin') throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  req.session = s;
  req.staff = staff;
  next();
}

/**
 * Client: signed-in user (or iinovon staff with a full-access session). Sets
 *   req.clientId, req.clientName, req.user (null for staff), req.perms, req.scope, req.actor, req.session
 * Every client query MUST filter by req.clientId (use lib/scoped.js).
 */
export async function requireClient(req, _res, next) {
  const s = await loadSession('client', cookies(req)[COOKIE.client]);
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  if (s.expired) throw new HttpError(401, 'session_expired', 'Your session ended. Sign in again.');
  const client = await one('SELECT id, name, code, status FROM client WHERE id = ?', [s.client_id]);
  if (!client) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  req.session = s;
  req.clientId = client.id;
  req.clientName = client.name;
  if (s.staff_access) {
    const staff = await one("SELECT id, name, email FROM staff WHERE id = ? AND status = 'active' AND role = 'super_admin'", [s.staff_id]);
    if (!staff) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
    req.user = null;
    req.staff = staff;
    req.perms = ALL;
    req.scope = 'all';
    req.actor = { type: 'staff', id: staff.id, name: staff.name, role_label: 'iinovon Super Admin' };
    return next();
  }
  if (client.status !== 'active') throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  const user = await one(
    `SELECT u.id, u.client_id, u.name, u.email, u.phone, u.status, u.role_id, u.totp_secret_enc IS NOT NULL AS two_factor,
            u.password_hash, u.password_history, r.name AS role_name, r.scope, r.locked AS role_locked
     FROM user u JOIN role r ON r.id = u.role_id WHERE u.id = ? AND u.client_id = ?`, [s.user_id, client.id]);
  if (!user || user.status !== 'active') throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  req.user = user;
  req.perms = await loadPermissions(user.role_id);
  req.scope = user.scope;
  req.actor = { type: 'user', id: user.id, name: user.name, role_label: user.role_name };
  next();
}

/** Permission check. Writes a `blocked` audit row when the role lacks it. */
export function can(module, action = 'view') {
  return async (req, _res, next) => {
    if (has(req.perms, module, action)) return next();
    await clientAudit(req, {
      action: action === 'view' ? 'Opened a page without access' : `Tried to ${action} without access`,
      module, record: MODULE_LABELS[module] ?? module, summary: `${req.method} ${req.originalUrl}`.slice(0, 500), result: 'blocked',
    });
    throw new HttpError(403, 'no_access', 'Your role doesn’t include this. Ask a Client admin if you need it.');
  };
}

/** For roles with scope 'own': SQL fragment + args limiting rows to ones the user created. */
export function ownScope(req, column = 'created_by') {
  if (req.scope === 'own' && req.user) return { sql: ` AND ${column} = ?`, args: [req.user.id] };
  return { sql: '', args: [] };
}
