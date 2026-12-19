// Shared sign-in state machine for the console (staff) and client (user) realms. See CONTRACT.md.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import QRCode from 'qrcode';
import { q, one } from '../db.js';
import {
  verifyPassword, hashPassword, passwordOk, passwordProblem, usedBefore, nextHistory, verifyTotp, newTotpSecret, otpauthUrl,
  encryptSecret, decryptSecret, newRecoveryCodes, useRecoveryCode,
} from './security.js';
import { HttpError, bad, check, isEmail, normEmail, clientInfo, cookies, cookieOpts, COOKIE } from './http.js';
import { createSession, loadSession, deleteSessionByToken, endSessions, createPending, loadPending, updatePending, clearPending, requirePending } from './sessions.js';
import { consoleAudit, clientAudit } from './audit.js';
import { sendMail, fmtPk } from './mail.js';

export const MSG = {
  invalid: 'That email and password don’t match.',
  enterEmail: 'Enter your email',
  validEmail: 'Enter a valid email address',
  enterPassword: 'Enter your password',
  enterCode: 'Enter the 6-digit code',
  wrongCode: 'That code didn’t work. Codes change every 30 seconds, so use the newest one.',
  rules: 'The password doesn’t meet every rule below',
  reused: 'Choose a password you haven’t used here',
  locked: 'Sign-in is paused for 15 minutes after 5 wrong tries.',
  inactive: 'This account can’t sign in right now. Ask your admin.',
  timedOut: 'Your sign-in timed out. Start again.',
};
const MAX_TRIES = 5;
const LOCK_MIN = 15;

export const authLimiter = rateLimit({
  windowMs: 15 * 60_000, limit: 50, standardHeaders: true, legacyHeaders: false,
  // Every sign-in page load asks GET /session; that read must not use up the tries meant for passwords and codes.
  skip: (req) => req.method === 'GET' && req.path === '/session',
  handler: (_req, res) => res.status(429).json({ error: { code: 'rate_limited', message: 'Too many tries from this network. Wait a few minutes and try again.' } }),
});

// Wrong tries for emails that have no account, so the response looks the same (no enumeration): the same
// "tries left" from the 3rd try and, after the 5th, the same 15-minute pause a real account gets (423 on every
// try until it ends, not 401 again on the 6th, which would tell the two apart).
const ghostTries = new Map(); // key -> { n, until }. Key: "staff:<email>" (console and station share staff) or "client:<email>".

/** Throws 423 while a no-account email is "paused". Call before checking the password. */
export function ghostLocked(key) {
  const g = ghostTries.get(key);
  if (g?.until && g.until > Date.now()) throw new HttpError(423, 'locked', MSG.locked, { locked_until: new Date(g.until).toISOString() });
}

export const ghostKey = (realm, email) => `${realm.name === 'client' ? 'client' : 'staff'}:${email}`;

/** A wrong try for an email with no account: always throws, exactly like a real account would. */
export function ghostWrongTry(key) {
  if (ghostTries.size > 10000) ghostTries.clear();
  const g = ghostTries.get(key);
  const n = (g && !(g.until && g.until <= Date.now()) ? g.n : 0) + 1;
  if (n >= MAX_TRIES) {
    const until = Date.now() + LOCK_MIN * 60_000;
    ghostTries.set(key, { n: 0, until });
    throw new HttpError(423, 'locked', MSG.locked, { locked_until: new Date(until).toISOString() });
  }
  ghostTries.set(key, { n, until: null });
  throw new HttpError(401, 'invalid_credentials', MSG.invalid, n >= 3 ? { tries_left: MAX_TRIES - n } : {});
}

/** Realm adapters: where accounts live and how they're audited. */
export const realms = {
  console: {
    name: 'console',
    cookie: COOKIE.console,
    table: 'staff',
    idField: 'staff_id',
    async findByEmail(email) {
      return (await q('SELECT * FROM staff WHERE email = ?', [email]))[0] ?? null;
    },
    async byId(id) { return one('SELECT * FROM staff WHERE id = ?', [id]); },
    // Operators may sign in here only to set their password and two-factor; they get no console session.
    canSignIn: (a) => a.status === 'active',
    // Super Admins sign in to the console with their password only (no authenticator code).
    // Operators still set up two-factor here, because the encoding station asks for their code.
    passwordOnly: (a) => a.role === 'super_admin',
    requires2fa: async () => true,
    sessionHours: async () => 8,
    async audit(req, a, action, detail) {
      await consoleAudit(req, { staff: a ? { id: a.id, name: a.name } : null, action, area: 'sign-in', detail, target_type: 'staff', target_id: a?.id });
    },
  },
  client: {
    name: 'client',
    cookie: COOKIE.client,
    table: 'user',
    idField: 'user_id',
    // Same email can exist at two clients: the password decides which account it is.
    async findAllByEmail(email) {
      return q(`SELECT u.*, r.name AS role_name, r.locked AS role_locked, c.name AS client_name, c.status AS client_status
                FROM user u JOIN role r ON r.id = u.role_id JOIN client c ON c.id = u.client_id WHERE u.email = ?`, [email]);
    },
    async byId(id) {
      return one(`SELECT u.*, r.name AS role_name, r.locked AS role_locked, c.name AS client_name, c.status AS client_status
                  FROM user u JOIN role r ON r.id = u.role_id JOIN client c ON c.id = u.client_id WHERE u.id = ?`, [id]);
    },
    canSignIn: (a) => ['active', 'locked'].includes(a.status) && a.client_status === 'active',
    // Client dashboard users sign in with their password only (no authenticator code).
    passwordOnly: () => true,
    async requires2fa(a) {
      if (a.role_locked) return true; // Client admin
      const s = await one('SELECT require_2fa_all FROM client_settings WHERE client_id = ?', [a.client_id]);
      return !!s?.require_2fa_all;
    },
    async sessionHours(a) {
      const s = await one('SELECT session_hours FROM client_settings WHERE client_id = ?', [a.client_id]);
      return s?.session_hours || 8;
    },
    async audit(req, a, action, detail, result = 'done') {
      if (!a) return;
      await clientAudit(req, {
        client_id: a.client_id, action, module: 'sign-in', record: a.email, summary: detail, result,
        actor: { type: 'user', id: a.id, name: a.name, role_label: a.role_name },
      });
    },
  },
};

async function signInEvent(realm, a, email, result, req) {
  const { ip, device } = clientInfo(req);
  await q('INSERT INTO sign_in_event (realm, user_id, staff_id, email, result, ip, device) VALUES (?,?,?,?,?,?,?)',
    [realm.name, realm.name === 'client' ? a?.id ?? null : null, realm.name === 'console' ? a?.id ?? null : null, email, result, ip, device]);
}

/** Last step: create the session, set the cookie, return { next: 'done' | 'change_password' }. */
export async function finishSignIn(realm, req, res, account, pending) {
  if (realm.name === 'console' && account.role === 'operator' && !account.must_change_password) {
    await clearPending(res, realm.name, pending?.id);
    await q('UPDATE staff SET failed_logins = 0, locked_until = NULL WHERE id = ?', [account.id]);
    await realm.audit(req, account, 'Operator set up sign-in', 'Password and two-factor ready for the encoding station');
    return { next: 'operator_done' };
  }
  const restricted = realm.name === 'console' && account.must_change_password ? 'change_password' : null;
  const hours = await realm.sessionHours(account);
  // Rotate: end any session this browser already had in this realm.
  const old = cookies(req)[realm.cookie];
  if (old) await deleteSessionByToken(old);
  const { token } = await createSession(req, {
    realm: realm.name,
    user_id: realm.name === 'client' ? account.id : null,
    staff_id: realm.name === 'console' ? account.id : null,
    client_id: account.client_id ?? null,
    restricted,
    hours,
  });
  res.cookie(realm.cookie, token, cookieOpts(hours * 3600_000));
  await clearPending(res, realm.name, pending?.id);
  const statusFix = realm.name === 'client' && account.status === 'locked' ? ", status = 'active'" : '';
  await q(`UPDATE ${realm.table} SET failed_logins = 0, locked_until = NULL, last_sign_in_at = NOW(3)${statusFix} WHERE id = ?`, [account.id]);
  await signInEvent(realm, account, account.email, 'ok', req);
  await realm.audit(req, account, 'Signed in', clientInfo(req).device);
  return { next: restricted ? 'change_password' : 'done', next_path: pending?.next_path || null };
}

async function wrongPassword(realm, req, account, email) {
  if (!account) ghostWrongTry(ghostKey(realm, email));
  const n = account.failed_logins + 1;
  if (n >= MAX_TRIES) {
    const until = new Date(Date.now() + LOCK_MIN * 60_000);
    const statusFix = realm.name === 'client' ? ", status = 'locked'" : '';
    await q(`UPDATE ${realm.table} SET failed_logins = 0, locked_until = ?${statusFix} WHERE id = ?`, [until, account.id]);
    await signInEvent(realm, account, email, 'locked', req);
    await realm.audit(req, account, 'Sign-in paused', '5 wrong passwords in a row', 'blocked');
    throw new HttpError(423, 'locked', MSG.locked, { locked_until: until.toISOString() });
  }
  await q(`UPDATE ${realm.table} SET failed_logins = ? WHERE id = ?`, [n, account.id]);
  await signInEvent(realm, account, email, 'wrong_password', req);
  await realm.audit(req, account, 'Wrong password', `Try ${n} of ${MAX_TRIES}`, 'failed');
  throw new HttpError(401, 'invalid_credentials', MSG.invalid, n >= 3 ? { tries_left: MAX_TRIES - n } : {});
}

/** After the password is accepted (sign-in) or set (invitation): decide the next step. */
async function afterPassword(realm, req, res, account, { forceSetup = false } = {}) {
  // Same-site path only: "//host" and "/\host" are treated as another origin by browsers; no control characters.
  const next_path = typeof req.body?.next === 'string' && /^\/(?![/\\])[^\\\s\x00-\x1f]*$/.test(req.body.next) ? req.body.next.slice(0, 255) : null;
  if (realm.passwordOnly?.(account) && !forceSetup) return finishSignIn(realm, req, res, account, { next_path });
  if (account.totp_secret_enc && !forceSetup) {
    await createPending(res, realm.name, { [realm.idField]: account.id, step: 'code', next_path });
    return { next: 'code' };
  }
  if (forceSetup || (await realm.requires2fa(account))) {
    await createPending(res, realm.name, { [realm.idField]: account.id, step: 'setup_2fa', next_path });
    return { next: 'setup_2fa' };
  }
  return finishSignIn(realm, req, res, account, { next_path });
}

/** The account a pending sign-in belongs to; 401 when it was removed or blocked meanwhile. */
export async function pendingAccount(realm, p) {
  const a = await realm.byId(realm.name === 'console' ? p.staff_id : p.user_id);
  const usable = a && (realm.name === 'console' ? a.status === 'active' : ['invited', 'active', 'locked'].includes(a.status) && a.client_status === 'active');
  if (!usable) throw new HttpError(401, 'unauthenticated', MSG.timedOut);
  return a;
}

/** Builds the /auth router for a realm. */
export function authRouter(realmName) {
  const realm = realms[realmName];
  const r = Router();
  r.use(authLimiter);

  r.get('/session', async (req, res) => {
    const s = await loadSession(realm.name, cookies(req)[realm.cookie]);
    const p = await loadPending(req, realm.name);
    res.json({ signed_in: !!(s && !s.expired), restricted: s?.restricted ?? null, pending_step: p?.step ?? null, expired: !!s?.expired });
  });

  r.post('/sign-in', async (req, res) => {
    const email = normEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    check([
      [email, 'email', MSG.enterEmail],
      [isEmail(email), 'email', MSG.validEmail],
      [password, 'password', MSG.enterPassword],
    ]);
    let account = null;
    if (realm.name === 'console') {
      account = await realm.findByEmail(email);
    } else {
      const all = await realm.findAllByEmail(email);
      // Prefer an account whose password matches; otherwise the first (for lockout counting).
      for (const a of all) if (a.password_hash && (await verifyPassword(password, a.password_hash))) { account = { ...a, _ok: true }; break; }
      if (!account) account = all.find((a) => a.password_hash) ?? null;
    }
    if (!account) ghostLocked(ghostKey(realm, email));
    if (account?.locked_until && new Date(account.locked_until) > new Date()) {
      await signInEvent(realm, account, email, 'locked', req);
      throw new HttpError(423, 'locked', MSG.locked, { locked_until: new Date(account.locked_until).toISOString() });
    }
    const ok = account?._ok ?? (await verifyPassword(password, account?.password_hash ?? null));
    if (!ok) await wrongPassword(realm, req, account, email);
    if (!realm.canSignIn(account)) {
      await signInEvent(realm, account, email, 'blocked', req);
      await realm.audit(req, account, 'Sign-in blocked', `Account status: ${account.status}`, 'blocked');
      throw new HttpError(403, 'blocked', MSG.inactive);
    }
    res.json(await afterPassword(realm, req, res, account));
  });

  r.post('/code', requirePending('code'), async (req, res) => {
    const account = await pendingAccount(realm, req.pending);
    if (!realm.canSignIn(account)) throw new HttpError(401, 'unauthenticated', MSG.timedOut);
    const recovery = typeof req.body?.recovery_code === 'string' ? req.body.recovery_code : null;
    if (recovery) {
      const left = useRecoveryCode(recovery, account.recovery_codes);
      if (!left) {
        await signInEvent(realm, account, account.email, 'wrong_code', req);
        throw bad('recovery_code', 'That recovery code didn’t work. Each code works once.');
      }
      await q(`UPDATE ${realm.table} SET recovery_codes = ? WHERE id = ?`, [JSON.stringify(left), account.id]);
      await realm.audit(req, account, 'Used a recovery code', `${left.length} codes left`);
    } else {
      const code = String(req.body?.code ?? '').replace(/\s+/g, '');
      check([[code, 'code', MSG.enterCode], [/^\d{6}$/.test(code), 'code', MSG.enterCode]]);
      if (!verifyTotp(decryptSecret(account.totp_secret_enc), code)) {
        await signInEvent(realm, account, account.email, 'wrong_code', req);
        throw bad('code', MSG.wrongCode);
      }
    }
    res.json(await finishSignIn(realm, req, res, account, req.pending));
  });

  r.get('/2fa-setup', requirePending('setup_2fa'), async (req, res) => {
    const account = await pendingAccount(realm, req.pending);
    let secret = req.pending.pending_totp_enc ? decryptSecret(req.pending.pending_totp_enc) : null;
    if (!secret) {
      secret = newTotpSecret();
      await updatePending(req.pending.id, { pending_totp_enc: encryptSecret(secret) });
    }
    const url = otpauthUrl(secret, account.email);
    res.json({ secret, otpauth_url: url, qr_data_url: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
  });

  r.post('/2fa-setup', requirePending('setup_2fa'), async (req, res) => {
    const account = await pendingAccount(realm, req.pending);
    const code = String(req.body?.code ?? '').replace(/\s+/g, '');
    check([[/^\d{6}$/.test(code), 'code', MSG.enterCode]]);
    const secret = decryptSecret(req.pending.pending_totp_enc);
    if (!secret || !verifyTotp(secret, code)) throw bad('code', MSG.wrongCode);
    const { codes, hashes } = newRecoveryCodes();
    await q(`UPDATE ${realm.table} SET totp_secret_enc = ?, recovery_codes = ? WHERE id = ?`, [encryptSecret(secret), JSON.stringify(hashes), account.id]);
    await updatePending(req.pending.id, { step: 'recovery_codes', pending_totp_enc: null });
    await realm.audit(req, account, 'Two-factor set up', 'Authenticator app added');
    res.json({ next: 'recovery_codes', recovery_codes: codes });
  });

  r.post('/recovery-ack', requirePending('recovery_codes'), async (req, res) => {
    if (req.body?.stored !== true) throw bad('stored', 'Tick the box once you have saved the codes');
    const account = await pendingAccount(realm, req.pending);
    if (realm.name === 'client' && account.status === 'invited') {
      await q("UPDATE user SET status = 'active', invite_token_hash = NULL, invite_expires_at = NULL WHERE id = ?", [account.id]);
      await realm.audit(req, account, 'Invitation accepted', 'Password, two-factor and recovery codes set');
      account.status = 'active';
    }
    res.json(await finishSignIn(realm, req, res, account, req.pending));
  });

  // Temporary password (staff) must be changed before anything else.
  r.post('/change-password', async (req, res) => {
    const s = await loadSession(realm.name, cookies(req)[realm.cookie]);
    if (!s || s.expired || s.restricted !== 'change_password') throw new HttpError(401, 'unauthenticated', MSG.timedOut);
    const account = await realm.byId(s.staff_id ?? s.user_id);
    const pw = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
    check([[passwordOk(pw), 'new_password', passwordProblem(pw)]]);
    if (await usedBefore(pw, account.password_hash, account.password_history)) throw bad('new_password', MSG.reused);
    await q(`UPDATE ${realm.table} SET password_hash = ?, password_history = ?, must_change_password = 0 WHERE id = ?`,
      [await hashPassword(pw), JSON.stringify(nextHistory(account.password_hash, account.password_history)), account.id]);
    await q('UPDATE session SET restricted = NULL WHERE id = ?', [s.id]);
    await endSessions({ [realm.idField]: account.id, exceptId: s.id });
    await realm.audit(req, account, 'Password changed', 'Temporary password replaced at first sign-in');
    await sendMail('changed', account.email, { name: account.name, when: fmtPk(new Date()), device: clientInfo(req).device });
    if (realm.name === 'console' && account.role === 'operator') {
      await q('DELETE FROM session WHERE id = ?', [s.id]);
      res.clearCookie(realm.cookie, cookieOpts());
      return res.json({ next: 'operator_done' });
    }
    res.json({ next: 'done' });
  });

  r.post('/sign-out', async (req, res) => {
    const token = cookies(req)[realm.cookie];
    const s = await loadSession(realm.name, token);
    if (s && !s.expired) {
      if (s.staff_access) {
        const staff = await one('SELECT id, name FROM staff WHERE id = ?', [s.staff_id]);
        await consoleAudit(req, { staff, action: 'Left client dashboard', area: 'clients', target_type: 'client', target_id: s.client_id });
      } else {
        const account = await realm.byId(s.staff_id ?? s.user_id);
        if (account) await realm.audit(req, account, 'Signed out', null);
      }
    }
    if (token) await deleteSessionByToken(token);
    res.clearCookie(realm.cookie, cookieOpts());
    await clearPending(res, realm.name, (await loadPending(req, realm.name))?.id);
    res.json({ ok: true });
  });

  return r;
}

export { afterPassword };
