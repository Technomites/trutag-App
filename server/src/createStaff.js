// Create (or reset) an iinovon staff account without a known password.
//   npm run staff:create -- <email> "<Full Name>" [super_admin|operator]
// Prints a one-time setup link (24 hours). The person chooses their own password there,
// then sets up two-factor at their first sign-in (docs/09: no default credentials).
import { pool, one, q } from './db.js';
import { isEmail, normEmail, str } from './lib/http.js';
import { randomToken, sha256, nextHistory } from './lib/security.js';
import { consoleAudit } from './lib/audit.js';
import { webUrl } from './lib/mail.js';

const [rawEmail, rawName, rawRole = 'super_admin'] = process.argv.slice(2);
const email = normEmail(rawEmail);
const name = str(rawName, 120);
const role = String(rawRole).trim();

function usage(msg) {
  console.error(`${msg}\nUsage: npm run staff:create -- <email> "<Full Name>" [super_admin|operator]`);
  process.exitCode = 1;
}

async function main() {
  if (!isEmail(email)) return usage('Enter a valid email address.');
  if (!name) return usage('Enter their full name.');
  if (!['super_admin', 'operator'].includes(role)) return usage('Role must be super_admin or operator.');

  const now = new Date();
  const existing = await one('SELECT id, name, password_hash, password_history FROM staff WHERE email = ?', [email]);
  let id;
  if (existing) {
    id = existing.id;
    // Reset: old password stops working (kept in history so it can't be reused), two-factor set up again.
    await q(
      `UPDATE staff SET name = ?, role = ?, status = 'active', password_hash = NULL, password_history = ?, must_change_password = 0,
         totp_secret_enc = NULL, recovery_codes = NULL, failed_logins = 0, locked_until = NULL WHERE id = ?`,
      [name, role, JSON.stringify(nextHistory(existing.password_hash, existing.password_history)), id]);
    await q('DELETE FROM session WHERE staff_id = ?', [id]);
    await q('DELETE FROM auth_pending WHERE staff_id = ?', [id]);
  } else {
    const r = await q(
      `INSERT INTO staff (name, email, role, status, password_hash, must_change_password, created_at) VALUES (?,?,?,'active',NULL,0,?)`,
      [name, email, role, now]);
    id = r.insertId;
  }
  await q("UPDATE password_reset SET used_at = ? WHERE realm = 'console' AND staff_id = ? AND used_at IS NULL", [now, id]);
  const token = randomToken();
  await q("INSERT INTO password_reset (token_hash, realm, staff_id, created_at, expires_at) VALUES (?, 'console', ?, ?, ?)",
    [sha256(token), id, now, new Date(now.getTime() + 24 * 3600_000)]);
  await consoleAudit(null, {
    staff: null, action: existing ? 'Teammate reset from command line' : 'Teammate added', area: 'team',
    detail: `${name} <${email}> · ${role === 'super_admin' ? 'Super Admin' : 'Operator'} · one-time setup link (24 hours)`,
    target_type: 'staff', target_id: id,
  });

  console.log(`\n${existing ? 'Reset' : 'Created'} ${role === 'super_admin' ? 'Super Admin' : 'Operator'}: ${name} <${email}>`);
  console.log('Send them this one-time setup link (works once, for 24 hours):');
  console.log(`\n  ${webUrl(`/console/reset/${token}`)}\n`);
  console.log('They choose their own password there, then set up two-factor at their first sign-in.');
}

try {
  await main();
} catch (e) {
  console.error('[staff:create] failed:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
