// Client-only auth endpoints (mounted at /api/auth, after authRouter('client')):
// forgot password, reset by email link, and accepting an invitation.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { q, one } from '../db.js';
import { HttpError, bad, check, isEmail, normEmail, clientInfo } from '../lib/http.js';
import { hashPassword, passwordOk, passwordProblem, usedBefore, nextHistory, randomToken, sha256 } from '../lib/security.js';
import { endSessions } from '../lib/sessions.js';
import { realms, afterPassword, MSG } from '../lib/authflow.js';
import { sendMail, webUrl, fmtPk } from '../lib/mail.js';

const RESET_MINUTES = 30;
const linkGone = () => new HttpError(410, 'gone', 'This link has expired or was already used.');
const inviteGone = () => new HttpError(410, 'gone', 'This invitation has expired or was already used. Ask your admin to send a new one.');

const limited = (_req, res) => res.status(429).json({ error: { code: 'rate_limited', message: 'Too many tries from this network. Wait a few minutes and try again.' } });
// Per IP, on top of the shared auth limiter.
const forgotLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, handler: limited });
const tokenLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false, handler: limited });

const isToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(t);

/** Creates a single-use 30-minute reset link for a client user and emails it. Older unused links stop working. */
export async function issueClientReset(user) {
  const token = randomToken();
  await q("UPDATE password_reset SET used_at = NOW(3) WHERE realm = 'client' AND user_id = ? AND used_at IS NULL", [user.id]);
  await q(
    `INSERT INTO password_reset (token_hash, realm, user_id, expires_at) VALUES (?, 'client', ?, DATE_ADD(NOW(3), INTERVAL ${RESET_MINUTES} MINUTE))`,
    [sha256(token), user.id],
  );
  await sendMail('reset', user.email, { name: user.name, link: webUrl(`/reset/${token}`) });
}

async function findReset(token) {
  if (!isToken(token)) return null;
  return one(
    `SELECT pr.id AS reset_id, u.id, u.status, c.status AS client_status
     FROM password_reset pr JOIN user u ON u.id = pr.user_id JOIN client c ON c.id = u.client_id
     WHERE pr.token_hash = ? AND pr.realm = 'client' AND pr.used_at IS NULL AND pr.expires_at > NOW(3)
       AND u.status IN ('active','locked') AND c.status = 'active'`,
    [sha256(token)],
  );
}

async function findInvite(token) {
  if (!isToken(token)) return null;
  return one(
    `SELECT u.id, u.name, u.email, c.name AS client_name
     FROM user u JOIN client c ON c.id = u.client_id
     WHERE u.invite_token_hash = ? AND u.status = 'invited' AND u.invite_expires_at > NOW(3) AND c.status = 'active'`,
    [sha256(token)],
  );
}

const router = Router();

// Always the same answer, and the work happens after the response, so neither the body nor the timing
// tells whether the email has an account.
router.post('/forgot', forgotLimiter, async (req, res) => {
  const email = normEmail(req.body?.email);
  check([[email, 'email', MSG.enterEmail], [isEmail(email), 'email', MSG.validEmail]]);
  res.status(202).json({ ok: true });
  try {
    const users = await q(
      `SELECT u.id, u.name, u.email FROM user u JOIN client c ON c.id = u.client_id
       WHERE u.email = ? AND u.status IN ('active','locked') AND c.status = 'active'`, [email]);
    for (const u of users) {
      await issueClientReset(u);
      const account = await realms.client.byId(u.id);
      await realms.client.audit(req, account, 'Password reset requested', 'Reset link emailed');
    }
  } catch (e) {
    console.error('[api] forgot password', e);
  }
});

router.get('/reset/:token', tokenLimiter, async (req, res) => {
  if (!(await findReset(req.params.token))) throw linkGone();
  res.json({ ok: true });
});

router.post('/reset', tokenLimiter, async (req, res) => {
  const token = req.body?.token;
  const pw = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
  const found = await findReset(token);
  if (!found) throw linkGone();
  check([[passwordOk(pw), 'new_password', passwordProblem(pw)]]);
  const account = await realms.client.byId(found.id);
  if (await usedBefore(pw, account.password_hash, account.password_history)) throw bad('new_password', MSG.reused);
  // Single use: only the request that flips used_at wins.
  const claim = await q('UPDATE password_reset SET used_at = NOW(3) WHERE id = ? AND used_at IS NULL', [found.reset_id]);
  if (!claim.affectedRows) throw linkGone();
  await q("UPDATE password_reset SET used_at = NOW(3) WHERE realm = 'client' AND user_id = ? AND used_at IS NULL", [account.id]);
  await q(
    `UPDATE user SET password_hash = ?, password_history = ?, failed_logins = 0, locked_until = NULL,
       status = IF(status = 'locked', 'active', status) WHERE id = ?`,
    [await hashPassword(pw), JSON.stringify(nextHistory(account.password_hash, account.password_history)), account.id],
  );
  await endSessions({ user_id: account.id, realm: 'client' });
  await realms.client.audit(req, account, 'Password reset', 'New password set from the email link');
  await sendMail('changed', account.email, { name: account.name, when: fmtPk(new Date()), device: clientInfo(req).device });
  res.json({ ok: true });
});

router.get('/invitation/:token', tokenLimiter, async (req, res) => {
  const inv = await findInvite(req.params.token);
  if (!inv) throw inviteGone();
  res.json({ name: inv.name, email: inv.email, client_name: inv.client_name });
});

router.post('/invitation/:token/accept', tokenLimiter, async (req, res) => {
  const inv = await findInvite(req.params.token);
  if (!inv) throw inviteGone();
  const pw = typeof req.body?.password === 'string' ? req.body.password : '';
  check([[passwordOk(pw), 'password', passwordProblem(pw)]]);
  // Sign-in is password-only, so setting the password finishes the invitation.
  // Single use: only the request that still finds the same open invitation wins.
  const claim = await q(
    `UPDATE user SET password_hash = ?, password_history = NULL, failed_logins = 0, locked_until = NULL,
       status = 'active', invite_token_hash = NULL, invite_expires_at = NULL
     WHERE id = ? AND status = 'invited' AND invite_token_hash = ?`,
    [await hashPassword(pw), inv.id, sha256(req.params.token)]);
  if (!claim.affectedRows) throw inviteGone();
  const account = await realms.client.byId(inv.id);
  await realms.client.audit(req, account, 'Invitation accepted', 'Password set from the invitation link');
  res.json(await afterPassword(realms.client, req, res, account));
});

export default router;
