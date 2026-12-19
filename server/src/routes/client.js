// Client dashboard API (mounted at /api). Every query goes through scoped(req) so it is filtered by the
// session's client_id; every permission is checked with can(); every change writes the client audit trail.
import { Router } from 'express';
import QRCode from 'qrcode';
import { tx } from '../db.js';
import {
  HttpError, bad, check, conflict, notFound, str, isEmail, normEmail, listParams, sendCsv, clientInfo,
} from '../lib/http.js';
import {
  verifyPassword, hashPassword, passwordOk, passwordProblem, usedBefore, nextHistory, randomToken, sha256, encryptSecret, decryptSecret,
  newTotpSecret, otpauthUrl, verifyTotp, newRecoveryCodes,
} from '../lib/security.js';
import { endSessions } from '../lib/sessions.js';
import { requireClient, can, ownScope } from '../lib/guards.js';
import { clientAudit, diff } from '../lib/audit.js';
import { sendMail, webUrl, fmtPk } from '../lib/mail.js';
import { MODULES, MODULE_ACTIONS, MODULE_LABELS, cleanPermissions, savePermissions, has } from '../lib/permissions.js';
import { scoped } from '../lib/scoped.js';
import { MSG } from '../lib/authflow.js';
import { issueClientReset } from './clientAuth.js';
import { clientExport } from '../lib/backup.js';
import { consoleAudit } from '../lib/audit.js';

const router = Router();
router.use(requireClient);

// ---------------------------------------------------------------- helpers

const ACTION_LABELS = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', export: 'Export', approve: 'Approve' };
const blocked = (message) => new HttpError(403, 'blocked', message);
const day = (d) => (d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null);
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v; // rejects 2026-02-30
const serialOf = (prefix, n) => `${prefix}-${String(n).padStart(6, '0')}`;
const num = (v) => Number(v ?? 0);
const bool = (v) => !!Number(v);
const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const optStr = (v, max) => (str(v, max) || null);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const word = (n) => WORDS[n] ?? String(n);
const meId = (req) => req.user?.id ?? null;
const logoUrl = (c) => (c?.logo_mime ? `/api/logo?v=${c.logo_updated_at ? new Date(c.logo_updated_at).getTime() : 0}` : null);

/** Same check as can(), callable inside a handler (e.g. ?format=csv needs `export`). */
async function need(req, module, action) {
  await can(module, action)(req, null, () => {});
}

/** Lists: wraps `sql` (already tenant-filtered) for count + page, or streams CSV with an "Exported" audit row. */
async function runList(req, res, db, { sql, args = [], sortable, defaultSort, map, csv }) {
  const p = listParams(req, sortable, defaultSort);
  const order = p.orderBy ? `ORDER BY ${p.orderBy}, x.id DESC` : 'ORDER BY x.id DESC';
  if (p.csv && csv) {
    await need(req, csv.module, 'export');
    const rows = (await db.q(`SELECT x.* FROM (${sql}) x ${order} LIMIT 50000`, args)).map(map);
    await clientAudit(req, {
      action: 'Exported', module: csv.module, record: MODULE_LABELS[csv.module],
      summary: `${plural(rows.length, csv.noun, csv.nouns)} · CSV`,
    });
    return sendCsv(res, `${csv.file}-${new Date().toISOString().slice(0, 10)}.csv`, csv.columns, rows);
  }
  const total = num((await db.one(`SELECT COUNT(*) AS n FROM (${sql}) x`, args))?.n);
  const rows = await db.q(`SELECT x.* FROM (${sql}) x ${order} LIMIT ? OFFSET ?`, [...args, p.page_size, p.offset]);
  return { items: rows.map(map), total, page: p.page, page_size: p.page_size, _p: p };
}
const sendList = (res, out) => { if (out && !res.headersSent) { delete out._p; res.json(out); } };

/** WHERE builder: w.add('x.col = ?', v) only when v is set. */
function where() {
  const parts = [], args = [];
  return {
    add(cond, ...vals) { parts.push(cond); args.push(...vals); return this; },
    sql() { return parts.length ? ` AND ${parts.join(' AND ')}` : ''; },
    args,
  };
}
const like = (s) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const qval = (req, k) => (typeof req.query[k] === 'string' && req.query[k] !== '' ? req.query[k] : null);

// ---------------------------------------------------------------- me

async function clientRow(req) {
  return scoped(req).one('SELECT id, name, code, theme_color, logo_mime, logo_updated_at, support_whatsapp, backup_allowed FROM client WHERE id = {{client}}');
}

async function twoFactorRequired(req) {
  if (!req.user) return false;
  if (req.user.role_locked) return true;
  const s = await scoped(req).one('SELECT require_2fa_all FROM client_settings WHERE client_id = {{client}}');
  return bool(s?.require_2fa_all);
}

router.get('/me', async (req, res) => {
  const db = scoped(req);
  const c = await clientRow(req);
  const open = has(req.perms, 'alerts', 'view')
    ? num((await db.one("SELECT COUNT(*) AS n FROM alert WHERE client_id = {{client}} AND status = 'open'"))?.n) : 0;
  const base = {
    permissions: req.perms, scope: req.scope,
    client: { id: c.id, name: c.name, code: c.code, theme_color: c.theme_color, logo_url: logoUrl(c), backup_allowed: bool(c.backup_allowed) },
    open_alerts: open,
  };
  if (!req.user) {
    return res.json({
      id: null, name: req.staff.name, email: req.staff.email, phone: null, role: { id: null, name: 'iinovon Super Admin' },
      ...base, staff_access: { staff_name: req.staff.name }, two_factor: false, two_factor_required: false, recovery_codes_left: 0,
      session_expires_at: req.session.expires_at,
    });
  }
  const u = await db.one('SELECT recovery_codes, last_sign_in_at FROM user WHERE client_id = {{client}} AND id = ?', [req.user.id]);
  res.json({
    id: req.user.id, name: req.user.name, email: req.user.email, phone: req.user.phone,
    role: { id: req.user.role_id, name: req.user.role_name, locked: bool(req.user.role_locked) },
    ...base, staff_access: null, two_factor: bool(req.user.two_factor), two_factor_required: false, // client users sign in with email + password only
    recovery_codes_left: Array.isArray(u?.recovery_codes) ? u.recovery_codes.length : 0,
    last_sign_in_at: u?.last_sign_in_at ?? null, session_expires_at: req.session.expires_at,
  });
});

function userOnly(req) {
  if (!req.user) throw blocked('This is for the client’s own users. iinovon staff can’t change it here.');
}

router.patch('/me', async (req, res) => {
  userOnly(req);
  const db = scoped(req);
  const after = {};
  if ('name' in (req.body ?? {})) { after.name = str(req.body.name, 120); check([[after.name, 'name', 'Enter your full name']]); }
  if ('phone' in (req.body ?? {})) after.phone = optStr(req.body.phone, 30);
  const before = { name: req.user.name, phone: req.user.phone };
  const changes = diff(before, after, { name: 'Full name', phone: 'Phone' });
  if (changes.length) {
    await db.q('UPDATE user SET name = ?, phone = ? WHERE client_id = {{client}} AND id = ?',
      [after.name ?? before.name, 'phone' in after ? after.phone : before.phone, req.user.id]);
    await clientAudit(req, { action: 'Edited', module: 'users', record: after.name ?? before.name, summary: 'Changed their own profile', changes });
  }
  res.json({ item: { id: req.user.id, name: after.name ?? before.name, email: req.user.email, phone: 'phone' in after ? after.phone : before.phone } });
});

router.post('/me/password', async (req, res) => {
  userOnly(req);
  const cur = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
  const pw = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
  check([[cur, 'current_password', MSG.enterPassword]]);
  if (!(await verifyPassword(cur, req.user.password_hash))) {
    await clientAudit(req, { action: 'Password change failed', module: 'sign-in', record: req.user.email, summary: 'Wrong current password', result: 'failed' });
    throw bad('current_password', 'That isn’t your current password');
  }
  check([[passwordOk(pw), 'new_password', passwordProblem(pw)]]);
  if (await usedBefore(pw, req.user.password_hash, req.user.password_history)) throw bad('new_password', MSG.reused);
  await scoped(req).q('UPDATE user SET password_hash = ?, password_history = ? WHERE client_id = {{client}} AND id = ?',
    [await hashPassword(pw), JSON.stringify(nextHistory(req.user.password_hash, req.user.password_history)), req.user.id]);
  await endSessions({ user_id: req.user.id, exceptId: req.session.id, realm: 'client' });
  await clientAudit(req, { action: 'Password changed', module: 'sign-in', record: req.user.email, summary: 'Changed from My profile · other devices signed out' });
  await sendMail('changed', req.user.email, { name: req.user.name, when: fmtPk(new Date()), device: clientInfo(req).device });
  res.json({ ok: true });
});

async function passwordChanges(db, email) {
  const rows = await db.q(
    `SELECT at, actor_name, action, summary, ip, device FROM audit
     WHERE client_id = {{client}} AND record = ? AND result = 'done'
       AND action IN ('Password changed','Password reset','Password reset forced','Password set','Password set by admin')
     ORDER BY id DESC LIMIT 20`, [email]);
  return rows.map((r) => ({ at: r.at, by: r.actor_name, how: [r.action, r.summary].filter(Boolean).join(' · '), ip: r.ip, device: r.device }));
}
async function signIns(db, userId, limit = 20) {
  const rows = await db.q(
    `SELECT e.at, e.result, e.ip, e.device FROM sign_in_event e JOIN user u ON u.id = e.user_id AND u.client_id = {{client}}
     WHERE e.realm = 'client' AND e.user_id = ? ORDER BY e.id DESC LIMIT ${Number(limit)}`, [userId]);
  return rows;
}
async function sessionsOf(req, db, userId) {
  const rows = await db.q(
    `SELECT id, device, ip, place, created_at, last_active_at, expires_at, staff_access FROM session
     WHERE client_id = {{client}} AND realm = 'client' AND user_id = ? AND expires_at > NOW(3) ORDER BY last_active_at DESC`, [userId]);
  return rows.map((s) => ({ ...s, staff_access: bool(s.staff_access), current: s.id === req.session.id }));
}

router.get('/me/sessions', async (req, res) => {
  userOnly(req);
  const db = scoped(req);
  res.json({
    items: await sessionsOf(req, db, req.user.id),
    sign_ins: await signIns(db, req.user.id, 10),
    password_changes: await passwordChanges(db, req.user.email),
  });
});

router.delete('/me/sessions/others', async (req, res) => {
  userOnly(req);
  await endSessions({ user_id: req.user.id, exceptId: req.session.id, realm: 'client' });
  await clientAudit(req, { action: 'Signed out other devices', module: 'sign-in', record: req.user.email, summary: 'From My profile' });
  res.json({ ok: true });
});

router.delete('/me/sessions/:id', async (req, res) => {
  userOnly(req);
  const id = idOf(req.params.id);
  if (!id || id === req.session.id) throw notFound();
  const r = await scoped(req).q("DELETE FROM session WHERE client_id = {{client}} AND realm = 'client' AND user_id = ? AND id = ?", [req.user.id, id]);
  if (!r.affectedRows) throw notFound();
  await clientAudit(req, { action: 'Signed out a device', module: 'sign-in', record: req.user.email, summary: 'From My profile' });
  res.json({ ok: true });
});

router.post('/me/recovery-codes', async (req, res) => {
  userOnly(req);
  if (!req.user.two_factor) throw conflict('Set up two-factor sign-in first.');
  const { codes, hashes } = newRecoveryCodes();
  await scoped(req).q('UPDATE user SET recovery_codes = ? WHERE client_id = {{client}} AND id = ?', [JSON.stringify(hashes), req.user.id]);
  await clientAudit(req, { action: 'New recovery codes', module: 'sign-in', record: req.user.email, summary: 'Old codes stopped working' });
  res.json({ recovery_codes: codes });
});

// Moving two-factor to a new phone: the new secret waits (encrypted) in auth_pending until a code from it is confirmed.
const MOVE_2FA_DELETE = `DELETE ap FROM auth_pending ap JOIN user u ON u.id = ap.user_id AND u.client_id = {{client}}
  WHERE ap.realm = 'client' AND ap.step = 'move_2fa' AND ap.user_id = ?`;
router.post('/me/2fa/move', async (req, res) => {
  userOnly(req);
  const secret = newTotpSecret();
  await tx(async (t) => {
    const db = scoped(req, t);
    await db.q(MOVE_2FA_DELETE, [req.user.id]);
    await db.q(
      `INSERT INTO auth_pending (token_hash, realm, user_id, step, pending_totp_enc, expires_at)
       SELECT ?, 'client', u.id, 'move_2fa', ?, DATE_ADD(NOW(3), INTERVAL 15 MINUTE) FROM user u WHERE u.client_id = {{client}} AND u.id = ?`,
      [sha256(randomToken()), encryptSecret(secret), req.user.id]);
  });
  const url = otpauthUrl(secret, req.user.email);
  res.json({ secret, otpauth_url: url, qr_data_url: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
});

router.post('/me/2fa/move/confirm', async (req, res) => {
  userOnly(req);
  const code = String(req.body?.code ?? '').replace(/\s+/g, '');
  check([[/^\d{6}$/.test(code), 'code', MSG.enterCode]]);
  const db = scoped(req);
  const p = await db.one(
    `SELECT ap.id, ap.pending_totp_enc FROM auth_pending ap JOIN user u ON u.id = ap.user_id AND u.client_id = {{client}}
     WHERE ap.realm = 'client' AND ap.step = 'move_2fa' AND ap.user_id = ? AND ap.expires_at > NOW(3) ORDER BY ap.id DESC LIMIT 1`, [req.user.id]);
  if (!p) throw new HttpError(410, 'gone', 'This setup timed out. Start again.');
  const secret = decryptSecret(p.pending_totp_enc);
  if (!verifyTotp(secret, code)) throw bad('code', MSG.wrongCode);
  await db.q('UPDATE user SET totp_secret_enc = ? WHERE client_id = {{client}} AND id = ?', [encryptSecret(secret), req.user.id]);
  await db.q(MOVE_2FA_DELETE, [req.user.id]);
  await clientAudit(req, { action: 'Two-factor moved', module: 'sign-in', record: req.user.email, summary: 'Authenticator app moved to a new phone' });
  res.json({ ok: true });
});

router.post('/no-access', async (req, res) => {
  const m = str(req.body?.module, 20);
  check([[MODULES.includes(m), 'module', 'Choose a page']]);
  await clientAudit(req, {
    action: 'Opened a page without access', module: m, record: MODULE_LABELS[m],
    summary: `Role ${req.actor.role_label ?? ''} can’t open ${MODULE_LABELS[m]}`.trim(), result: 'blocked',
  });
  res.json({ ok: true });
});

router.get('/logo', async (req, res) => {
  const c = await scoped(req).one('SELECT logo_mime, logo_data FROM client WHERE id = {{client}}');
  if (!c?.logo_data || !c.logo_mime) throw notFound();
  res.setHeader('Content-Type', c.logo_mime);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.send(c.logo_data);
});

// ---------------------------------------------------------------- overview

const SCAN_SQL = `SELECT s.id, s.at, s.counter, s.result, s.reason, s.key_batch_code, s.city, s.country, s.tag_id,
    t.serial, t.batch_id, p.name AS product_name, s.viewed_at
  FROM scan s
  LEFT JOIN tag t ON t.id = s.tag_id AND t.client_id = {{client}}
  LEFT JOIN batch b ON b.id = t.batch_id AND b.client_id = {{client}}
  LEFT JOIN product p ON p.id = b.product_id AND p.client_id = {{client}}
  WHERE s.client_id = {{client}}`;
const scanItem = (r) => ({
  id: r.id, at: r.at, serial: r.serial ?? null, product_name: r.product_name ?? null, counter: r.counter, result: r.result,
  reason: r.reason, key_batch_code: r.key_batch_code, city: r.city, country: r.country, batch_id: r.batch_id ?? null,
});

router.get('/overview', can('overview'), async (req, res) => {
  const db = scoped(req);
  const days = { '7d': 7, '30d': 30, '90d': 90 }[req.query.period] ?? 30;
  const period = `${days}d`;
  const since = new Date(Date.now() - days * 86400_000);
  const tags = await db.one(
    "SELECT SUM(status = 'active') AS in_use, SUM(status = 'active' AND taps > 0) AS tapped FROM tag WHERE client_id = {{client}}");
  const batches = await db.one('SELECT COUNT(*) AS n FROM batch WHERE client_id = {{client}}');
  const scans = await db.one(
    `SELECT COUNT(*) AS taps, SUM(result = 'genuine') AS genuine, SUM(result = 'not_genuine') AS not_genuine, SUM(result = 'link_used') AS link_used
     FROM scan WHERE client_id = {{client}} AND at >= ?`, [since]);
  const lastNg = await db.one("SELECT MAX(at) AS at FROM scan WHERE client_id = {{client}} AND result = 'not_genuine'");
  const open = await db.q(
    `SELECT a.type, COUNT(*) AS n, MAX(s.at) AS latest FROM alert a JOIN scan s ON s.id = a.scan_id AND s.client_id = {{client}}
     WHERE a.client_id = {{client}} AND a.status = 'open' GROUP BY a.type`);
  const ng = num(open.find((r) => r.type === 'not_genuine')?.n);
  const lu = num(open.find((r) => r.type === 'link_used')?.n);
  const count = ng + lu;
  let summary = null;
  if (count) {
    const latest = open.map((r) => new Date(r.latest)).sort((a, b) => b - a)[0];
    const parts = [];
    if (ng) parts.push(`${word(ng)} ${ng === 1 ? 'tap' : 'taps'} used a link that no TRUTAG tag made`);
    if (lu) parts.push(`${parts.length ? word(lu).toLowerCase() : word(lu)} ${lu === 1 ? 'link was' : 'links were'} used again`);
    summary = `${parts.join(' and ')} (latest ${fmtPk(latest)}). If ${count === 1 ? 'it was your own test, mark it' : 'they were your own tests, mark them'} checked.`;
  }
  const live = await db.q(`SELECT x.* FROM (${SCAN_SQL}) x ORDER BY x.at DESC, x.id DESC LIMIT 8`);
  res.json({
    period,
    kpis: {
      tags_in_use: num(tags?.in_use), tags_tapped: num(tags?.tapped), batches: num(batches?.n), taps: num(scans?.taps),
      genuine: num(scans?.genuine), not_genuine: num(scans?.not_genuine), link_used: num(scans?.link_used),
      last_not_genuine_at: lastNg?.at ?? null,
    },
    needs_a_look: { count, not_genuine: ng, link_used: lu, summary },
    live: live.map(scanItem),
  });
});

// ---------------------------------------------------------------- products

// The category name comes from product_category (product.category is the old free-text column, no longer written).
const PRODUCT_SQL = `SELECT p.id, p.name, p.sku, p.gtin, p.category_id, pc.name AS category, p.url, p.created_by, p.created_at,
    (SELECT COUNT(*) FROM batch b WHERE b.client_id = {{client}} AND b.product_id = p.id) AS batches,
    (SELECT COUNT(*) FROM tag t JOIN batch b ON b.id = t.batch_id WHERE t.client_id = {{client}} AND b.product_id = p.id) AS tags,
    (SELECT COALESCE(SUM(t.taps), 0) FROM tag t JOIN batch b ON b.id = t.batch_id WHERE t.client_id = {{client}} AND b.product_id = p.id) AS taps
  FROM product p LEFT JOIN product_category pc ON pc.id = p.category_id AND pc.client_id = {{client}}
  WHERE p.client_id = {{client}}`;
const productItem = (r, details = []) => ({
  id: r.id, name: r.name, sku: r.sku, gtin: r.gtin, category_id: r.category_id ?? null, category: r.category ?? null, url: r.url, details,
  tags: num(r.tags), taps: num(r.taps), batches: num(r.batches), created_at: r.created_at,
});

async function detailsFor(db, ids) {
  if (!ids.length) return new Map();
  const rows = await db.q(
    `SELECT d.product_id, d.label, d.value FROM product_detail d JOIN product p ON p.id = d.product_id AND p.client_id = {{client}}
     WHERE d.product_id IN (?) ORDER BY d.product_id, d.position, d.id`, [ids]);
  const m = new Map();
  for (const r of rows) { if (!m.has(r.product_id)) m.set(r.product_id, []); m.get(r.product_id).push({ label: r.label, value: r.value }); }
  return m;
}

async function getProduct(req, db, id) {
  const pid = idOf(id);
  if (!pid) throw notFound();
  const own = ownScope(req, 'p.created_by');
  const r = await db.one(`${PRODUCT_SQL} AND p.id = ?${own.sql}`, [pid, ...own.args]);
  if (!r) throw notFound();
  return productItem(r, (await detailsFor(db, [r.id])).get(r.id) ?? []);
}

function readProduct(body, partial = false) {
  const b = body ?? {};
  const out = {};
  const pick = (k) => !partial || k in b;
  if (pick('name')) out.name = str(b.name, 80);
  if (pick('sku')) out.sku = str(b.sku, 40);
  if (pick('gtin')) out.gtin = optStr(b.gtin, 20);
  let badCategory = false;
  if (pick('category_id')) {
    const raw = b.category_id;
    out.category_id = raw === null || raw === undefined || raw === '' ? null : idOf(raw);
    badCategory = raw !== null && raw !== undefined && raw !== '' && !out.category_id;
  }
  if (pick('url')) out.url = optStr(b.url, 255);
  let halfDetail = false;
  if (pick('details')) {
    // Fully empty rows are ignored; a row with only a label or only a value is an error, and so are more than 8 rows.
    out.details = (Array.isArray(b.details) ? b.details : [])
      .map((d) => ({ label: str(d?.label, 60), value: str(d?.value, 255) }))
      .filter((d) => d.label || d.value);
    halfDetail = out.details.some((d) => !d.label || !d.value);
  }
  const rawName = typeof b.name === 'string' ? b.name.trim() : '';
  const rawSku = typeof b.sku === 'string' ? b.sku.trim() : '';
  check([
    [!('name' in out) || out.name, 'name', 'Enter the product name'],
    [!('name' in out) || rawName.length <= 80, 'name', 'Use up to 80 characters'],
    [!('sku' in out) || out.sku, 'sku', 'Enter the SKU'],
    [!('sku' in out) || rawSku.length <= 40, 'sku', 'Use up to 40 characters'],
    // GS1 GTINs are 8, 12, 13 or 14 digits (same rule as the product form).
    [!out.gtin || /^(\d{8}|\d{12,14})$/.test(out.gtin), 'gtin', 'A GTIN is 8, 12, 13 or 14 digits'],
    [!badCategory, 'category_id', CATEGORY_PICK],
    [!halfDetail, 'details', 'Fill in both the label and the value of each detail, or remove it'],
    [!out.details || out.details.length <= 8, 'details', 'A product can show up to 8 details'],
    [!out.url || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(out.url), 'url', 'Enter a web address that starts with https://'],
  ]);
  return out;
}

/** Checks a product's category_id belongs to this client; returns its name (null for "No category"). */
async function categoryName(db, id) {
  if (!id) return null;
  const c = await db.one('SELECT name FROM product_category WHERE client_id = {{client}} AND id = ?', [id]);
  if (!c) throw bad('category_id', CATEGORY_PICK);
  return c.name;
}
const CATEGORY_PICK = 'Choose a category from the list';
const PRODUCT_LABELS = { name: 'Name', sku: 'SKU', gtin: 'GTIN', category: 'Category', url: 'Web address', details: 'Details' };

async function skuTaken(db, sku, exceptId = 0) {
  return !!(await db.one('SELECT id FROM product WHERE client_id = {{client}} AND sku = ? AND id <> ?', [sku, exceptId]));
}
const SKU_TAKEN = 'Another product already uses this SKU';
const dupGuard = (e, message, field) => { if (e?.code === 'ER_DUP_ENTRY') throw conflict(message, field); throw e; };

async function saveDetails(db, productId, details) {
  await db.q('DELETE d FROM product_detail d JOIN product p ON p.id = d.product_id AND p.client_id = {{client}} WHERE d.product_id = ?', [productId]);
  // INSERT ... SELECT from this client's product row, so a detail can't be attached to another client's product.
  for (const [i, d] of details.entries()) {
    await db.q('INSERT INTO product_detail (product_id, label, value, position) SELECT p.id, ?, ?, ? FROM product p WHERE p.client_id = {{client}} AND p.id = ?',
      [d.label, d.value, i, productId]);
  }
}

router.get('/products', can('products'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  const own = ownScope(req, 'y.created_by');
  const q = str(req.query.q, 120);
  if (q) w.add('(y.name LIKE ? OR y.sku LIKE ? OR y.gtin LIKE ?)', like(q), like(q), like(q));
  if (req.query.category_id === 'none') w.add('y.category_id IS NULL');
  else if (idOf(req.query.category_id)) w.add('y.category_id = ?', idOf(req.query.category_id));
  const cat = str(req.query.category, 80); // older links: a category name
  if (cat) w.add('y.category LIKE ?', like(cat));
  if (['none', 'not_set'].includes(req.query.gtin)) w.add('y.gtin IS NULL');
  if (req.query.gtin === 'set') w.add('y.gtin IS NOT NULL');
  const minTags = Number(req.query.tags_min ?? req.query.min_tags);
  const minTaps = Number(req.query.taps_min ?? req.query.min_taps);
  if (minTags > 0) w.add('y.tags >= ?', minTags);
  if (minTaps > 0) w.add('y.taps >= ?', minTaps);
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${PRODUCT_SQL}) y WHERE 1=1${w.sql()}${own.sql}`, args: [...w.args, ...own.args],
    sortable: { name: 'x.name', sku: 'x.sku', tags: 'x.tags', taps: 'x.taps', created_at: 'x.created_at' }, defaultSort: 'created_at',
    map: (r) => productItem(r),
    csv: {
      module: 'products', file: 'products', noun: 'product',
      columns: [['Product', (r) => r.name], ['SKU', (r) => r.sku], ['GTIN', (r) => r.gtin], ['Category', (r) => r.category],
        ['Web address', (r) => r.url], ['Batches', (r) => r.batches], ['Tags', (r) => r.tags], ['Taps', (r) => r.taps], ['Created', (r) => r.created_at]],
    },
  });
  if (out?.items) {
    const m = await detailsFor(db, out.items.map((i) => i.id));
    for (const i of out.items) i.details = m.get(i.id) ?? [];
    out.categories = await db.q('SELECT id, name FROM product_category WHERE client_id = {{client}} ORDER BY name');
  }
  sendList(res, out);
});

router.post('/products', can('products', 'create'), async (req, res) => {
  const db = scoped(req);
  const p = readProduct(req.body);
  const category = await categoryName(db, p.category_id);
  if (await skuTaken(db, p.sku)) throw conflict(SKU_TAKEN, 'sku');
  const r = await db.q('INSERT INTO product (client_id, name, sku, gtin, category_id, url, created_by) VALUES ({{client}},?,?,?,?,?,?)',
    [p.name, p.sku, p.gtin, p.category_id, p.url, meId(req)]).catch((e) => dupGuard(e, SKU_TAKEN, 'sku'));
  await saveDetails(db, r.insertId, p.details);
  await clientAudit(req, {
    action: 'Created', module: 'products', record: p.name, summary: `SKU ${p.sku}`,
    changes: diff({}, { ...p, category, details: p.details.map((d) => `${d.label}: ${d.value}`).join('; ') || null }, PRODUCT_LABELS),
  });
  res.status(201).json({ item: await getProduct(req, db, r.insertId) });
});

router.get('/products/:id', can('products'), async (req, res) => {
  res.json({ item: await getProduct(req, scoped(req), req.params.id) });
});

router.patch('/products/:id', can('products', 'edit'), async (req, res) => {
  const db = scoped(req);
  const before = await getProduct(req, db, req.params.id);
  const p = readProduct(req.body, true);
  if ('category_id' in p) p.category = await categoryName(db, p.category_id);
  if (p.sku && p.sku !== before.sku && (await skuTaken(db, p.sku, before.id))) throw conflict(SKU_TAKEN, 'sku');
  const fields = ['name', 'sku', 'gtin', 'category_id', 'url'].filter((k) => k in p);
  if (fields.length) {
    await db.q(`UPDATE product SET ${fields.map((k) => `${k} = ?`).join(', ')} WHERE client_id = {{client}} AND id = ?`,
      [...fields.map((k) => p[k]), before.id]).catch((e) => dupGuard(e, SKU_TAKEN, 'sku'));
  }
  if (p.details) await saveDetails(db, before.id, p.details);
  const fmt = (d) => d.map((x) => `${x.label}: ${x.value}`).join('; ') || null;
  const changes = diff({ ...before, details: fmt(before.details) }, { ...p, ...(p.details ? { details: fmt(p.details) } : {}) }, PRODUCT_LABELS);
  if (changes.length) {
    await clientAudit(req, { action: 'Edited', module: 'products', record: p.name ?? before.name, summary: `Changed ${changes.map((c) => c[0].toLowerCase()).join(', ')}`, changes });
  }
  res.json({ item: await getProduct(req, db, before.id) });
});

router.delete('/products/:id', can('products', 'delete'), async (req, res) => {
  const db = scoped(req);
  const p = await getProduct(req, db, req.params.id);
  if (p.batches || p.tags) throw conflict('This product has batches or tags, so it can’t be deleted.');
  await db.q('DELETE FROM product WHERE client_id = {{client}} AND id = ?', [p.id]).catch((e) => {
    if (e?.code === 'ER_ROW_IS_REFERENCED_2') throw conflict('This product has batches or tags, so it can’t be deleted.');
    throw e;
  });
  await clientAudit(req, { action: 'Deleted', module: 'products', record: p.name, summary: `SKU ${p.sku} · no batches or tags` });
  res.json({ ok: true });
});

router.post('/products/:id/duplicate', can('products', 'create'), async (req, res) => {
  const db = scoped(req);
  const src = await getProduct(req, db, req.params.id);
  let sku = null;
  for (let i = 1; i < 1000 && !sku; i++) {
    const suffix = i === 1 ? '-COPY' : `-COPY${i}`;
    const cand = `${src.sku.slice(0, 40 - suffix.length)}${suffix}`;
    if (!(await skuTaken(db, cand))) sku = cand;
  }
  if (!sku) throw conflict(SKU_TAKEN, 'sku');
  const name = `${src.name.slice(0, 80 - 7)} (copy)`;
  const r = await db.q('INSERT INTO product (client_id, name, sku, gtin, category_id, url, created_by) VALUES ({{client}},?,?,?,?,?,?)',
    [name, sku, src.gtin, src.category_id, src.url, meId(req)]).catch((e) => dupGuard(e, SKU_TAKEN, 'sku'));
  await saveDetails(db, r.insertId, src.details);
  await clientAudit(req, { action: 'Created', module: 'products', record: name, summary: `Copy of ${src.name} · SKU ${sku}` });
  res.status(201).json({ item: await getProduct(req, db, r.insertId) });
});

// ---------------------------------------------------------------- product categories
// Uses the products permissions. Everyone who can see products sees the whole list (the product form picks from it);
// a role limited to its own records ("own" scope) counts only its own products and edits or deletes only categories it made.

const CATEGORY_SQL = (ownSql = '') => `SELECT c.id, c.name, c.description, c.created_by, c.created_at,
    (SELECT COUNT(*) FROM product p WHERE p.client_id = {{client}} AND p.category_id = c.id${ownSql}) AS products
  FROM product_category c WHERE c.client_id = {{client}}`;
const categoryItem = (r) => ({ id: r.id, name: r.name, description: r.description, products: num(r.products), created_at: r.created_at });
const CATEGORY_TAKEN = 'You already have a category with this name';
const CATEGORY_IN_USE = (n) => `${plural(n, 'product')} ${n === 1 ? 'uses' : 'use'} this category. Move ${n === 1 ? 'it' : 'them'} to another category first.`;

async function getCategory(req, db, id, { forChange = false } = {}) {
  const cid = idOf(id);
  if (!cid) throw notFound();
  const own = ownScope(req, 'p.created_by');
  const r = await db.one(`${CATEGORY_SQL(own.sql)} AND c.id = ?`, [...own.args, cid]);
  if (!r) throw notFound();
  if (forChange && req.scope === 'own' && req.user && r.created_by !== req.user.id) {
    throw blocked('Your role can change only the categories you added.');
  }
  return r;
}

function readCategory(body, partial = false) {
  const b = body ?? {};
  const out = {};
  if (!partial || 'name' in b) out.name = str(b.name, 80);
  if (!partial || 'description' in b) out.description = optStr(b.description, 255);
  const rawName = typeof b.name === 'string' ? b.name.trim() : '';
  const rawDesc = typeof b.description === 'string' ? b.description.trim() : '';
  check([
    [!('name' in out) || out.name, 'name', 'Enter the category name'],
    [!('name' in out) || rawName.length <= 80, 'name', 'Use up to 80 characters'],
    [!('description' in out) || rawDesc.length <= 255, 'description', 'Use up to 255 characters'],
  ]);
  return out;
}

async function categoryTaken(db, name, exceptId = 0) {
  // The table's _ci collation makes this case-insensitive.
  return !!(await db.one('SELECT id FROM product_category WHERE client_id = {{client}} AND name = ? AND id <> ?', [name, exceptId]));
}

router.get('/product-categories', can('products'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  const own = ownScope(req, 'p.created_by');
  const q = str(req.query.q, 120);
  if (q) w.add('(y.name LIKE ? OR y.description LIKE ?)', like(q), like(q));
  if (req.query.used === 'yes') w.add('y.products > 0');
  if (req.query.used === 'no') w.add('y.products = 0');
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${CATEGORY_SQL(own.sql)}) y WHERE 1=1${w.sql()}`, args: [...own.args, ...w.args],
    sortable: { name: 'x.name', products: 'x.products', created_at: 'x.created_at' }, defaultSort: 'name',
    map: categoryItem,
    csv: {
      module: 'products', file: 'product-categories', noun: 'product category', nouns: 'product categories',
      columns: [['Category', (r) => r.name], ['Description', (r) => r.description], ['Products', (r) => r.products], ['Created', (r) => r.created_at]],
    },
  });
  sendList(res, out);
});

router.get('/product-categories/:id', can('products'), async (req, res) => {
  res.json({ item: categoryItem(await getCategory(req, scoped(req), req.params.id)) });
});

router.post('/product-categories', can('products', 'create'), async (req, res) => {
  const db = scoped(req);
  const c = readCategory(req.body);
  if (await categoryTaken(db, c.name)) throw conflict(CATEGORY_TAKEN, 'name');
  const r = await db.q('INSERT INTO product_category (client_id, name, description, created_by) VALUES ({{client}},?,?,?)',
    [c.name, c.description, meId(req)]).catch((e) => dupGuard(e, CATEGORY_TAKEN, 'name'));
  await clientAudit(req, {
    action: 'Created', module: 'products', record: c.name, summary: 'Product category',
    changes: diff({}, c, { name: 'Category', description: 'Description' }),
  });
  res.status(201).json({ item: categoryItem(await getCategory(req, db, r.insertId)) });
});

router.patch('/product-categories/:id', can('products', 'edit'), async (req, res) => {
  const db = scoped(req);
  const before = await getCategory(req, db, req.params.id, { forChange: true });
  const c = readCategory(req.body, true);
  if (c.name && (await categoryTaken(db, c.name, before.id))) throw conflict(CATEGORY_TAKEN, 'name');
  const fields = ['name', 'description'].filter((k) => k in c);
  if (fields.length) {
    await db.q(`UPDATE product_category SET ${fields.map((k) => `${k} = ?`).join(', ')} WHERE client_id = {{client}} AND id = ?`,
      [...fields.map((k) => c[k]), before.id]).catch((e) => dupGuard(e, CATEGORY_TAKEN, 'name'));
  }
  const changes = diff(before, c, { name: 'Category', description: 'Description' });
  if (changes.length) {
    await clientAudit(req, {
      action: 'Edited', module: 'products', record: c.name ?? before.name,
      summary: `Product category · changed ${changes.map((x) => x[0].toLowerCase()).join(', ')}`, changes,
    });
  }
  res.json({ item: categoryItem(await getCategory(req, db, before.id)) });
});

// DELETE /product-categories/:id[?move_to=<id>|none]: a category in use can't be deleted, unless its products are moved
// in the same step (to another category, or to "No category" with move_to=none). Moving products needs products: edit.
router.delete('/product-categories/:id', can('products', 'delete'), async (req, res) => {
  const db = scoped(req);
  const cat = await getCategory(req, db, req.params.id, { forChange: true });
  const moveTo = typeof req.query.move_to === 'string' && req.query.move_to !== '' ? req.query.move_to : null;
  const used = async (t) => num((await t.one('SELECT COUNT(*) AS n FROM product WHERE client_id = {{client}} AND category_id = ?', [cat.id]))?.n);
  let target = null;
  if (moveTo) {
    await need(req, 'products', 'edit');
    if (req.scope === 'own' && req.user) throw blocked('Your role can’t move other people’s products. Ask a Client admin.');
    if (moveTo !== 'none') {
      const tid = idOf(moveTo);
      if (!tid || tid === cat.id) throw bad('move_to', 'Choose another category');
      target = await db.one('SELECT id, name FROM product_category WHERE client_id = {{client}} AND id = ?', [tid]);
      if (!target) throw bad('move_to', 'Choose another category');
    }
  }
  const moved = await tx(async (t) => {
    const tdb = scoped(req, t);
    const n = await used(tdb);
    if (n && !moveTo) throw conflict(CATEGORY_IN_USE(n));
    if (n) await tdb.q('UPDATE product SET category_id = ? WHERE client_id = {{client}} AND category_id = ?', [target?.id ?? null, cat.id]);
    await tdb.q('DELETE FROM product_category WHERE client_id = {{client}} AND id = ?', [cat.id]);
    return n;
  }).catch((e) => {
    if (e?.code === 'ER_ROW_IS_REFERENCED_2') throw conflict(CATEGORY_IN_USE(1));
    throw e;
  });
  await clientAudit(req, {
    action: 'Deleted', module: 'products', record: cat.name,
    summary: moved ? `Product category · ${plural(moved, 'product')} moved to ${target ? target.name : 'No category'}` : 'Product category · no products',
  });
  res.json({ ok: true, moved });
});

// ---------------------------------------------------------------- batches

const BATCH_SQL = `SELECT b.id, b.product_id, p.name AS product_name, b.code, b.quantity, b.serial_prefix, b.serial_from, b.serial_to,
    b.made_on, b.key_batch_id, k.code AS key_batch_code, k.label_type, b.created_by, b.created_at,
    (SELECT COUNT(*) FROM tag t WHERE t.client_id = {{client}} AND t.batch_id = b.id) AS encoded
  FROM batch b
  JOIN product p ON p.id = b.product_id AND p.client_id = {{client}}
  JOIN key_batch k ON k.id = b.key_batch_id AND k.client_id = {{client}}
  WHERE b.client_id = {{client}}`;
const batchItem = (r) => ({
  id: r.id, product_id: r.product_id, product_name: r.product_name, code: r.code, quantity: r.quantity, serial_prefix: r.serial_prefix,
  serial_from: r.serial_from, serial_to: r.serial_to, first_serial: serialOf(r.serial_prefix, r.serial_from), last_serial: serialOf(r.serial_prefix, r.serial_to),
  made_on: day(r.made_on), encoded: num(r.encoded), key_batch_id: r.key_batch_id, key_batch_code: r.key_batch_code, label_type: r.label_type,
  created_at: r.created_at,
});

async function getBatch(req, db, id) {
  const bid = idOf(id);
  if (!bid) throw notFound();
  const own = ownScope(req, 'b.created_by');
  const r = await db.one(`${BATCH_SQL} AND b.id = ?${own.sql}`, [bid, ...own.args]);
  if (!r) throw notFound();
  return batchItem(r);
}

router.get('/batches', can('batches'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  const own = ownScope(req, 'y.created_by');
  const q = str(req.query.q, 120);
  if (q) {
    const m = /^([A-Za-z0-9]{1,8})-(\d{1,6})$/.exec(q);
    if (m) w.add('(y.serial_prefix = ? AND ? BETWEEN y.serial_from AND y.serial_to)', m[1].toUpperCase(), Number(m[2]));
    else w.add('(y.code LIKE ? OR y.product_name LIKE ? OR y.serial_prefix LIKE ?)', like(q), like(q), like(q));
  }
  if (idOf(req.query.product_id)) w.add('y.product_id = ?', idOf(req.query.product_id));
  if (idOf(req.query.key_batch_id)) w.add('y.key_batch_id = ?', idOf(req.query.key_batch_id));
  if (isDay(req.query.from)) w.add('y.made_on >= ?', req.query.from);
  if (isDay(req.query.to)) w.add('y.made_on <= ?', req.query.to);
  if (req.query.open === '1') w.add('y.encoded < y.quantity');
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${BATCH_SQL}) y WHERE 1=1${w.sql()}${own.sql}`, args: [...w.args, ...own.args],
    sortable: {
      code: 'x.code', product_name: 'x.product_name', made_on: 'x.made_on', created_at: 'x.created_at', encoded: 'x.encoded',
      quantity: 'x.quantity', key_batch_code: 'x.key_batch_code', serial_to: 'x.serial_to', serials: 'x.serial_from',
    }, defaultSort: 'created_at',
    map: batchItem,
    csv: {
      module: 'batches', file: 'batches', noun: 'batch', nouns: 'batches',
      columns: [['Batch', (r) => r.code], ['Product', (r) => r.product_name], ['Key batch', (r) => r.key_batch_code], ['First serial', (r) => r.first_serial],
        ['Last serial', (r) => r.last_serial], ['Quantity', (r) => r.quantity], ['Encoded', (r) => r.encoded], ['Made on', (r) => r.made_on], ['Created', (r) => r.created_at]],
    },
  });
  if (out?.items) {
    const own2 = ownScope(req, 'p.created_by');
    const prefixes = await db.q('SELECT serial_prefix, MAX(serial_to) AS last FROM batch WHERE client_id = {{client}} GROUP BY serial_prefix');
    out.next_serial = Object.fromEntries(prefixes.map((r) => [r.serial_prefix, num(r.last) + 1]));
    out.products = await db.q(`SELECT p.id, p.name, p.sku FROM product p WHERE p.client_id = {{client}}${own2.sql} ORDER BY p.name`, own2.args);
    out.key_batches = await db.q(
      "SELECT id, code, label_type, capacity, used, status FROM key_batch WHERE client_id = {{client}} AND status <> 'retired' ORDER BY created_at DESC");
  }
  sendList(res, out);
});

router.get('/batches/:id', can('batches'), async (req, res) => {
  res.json({ item: await getBatch(req, scoped(req), req.params.id) });
});

// Serial list of one batch as CSV (every serial in the range, with the UID once encoded). Export permission + audit.
router.get('/batches/:id/serials', can('batches'), async (req, res) => {
  const db = scoped(req);
  const b = await getBatch(req, db, req.params.id);
  await need(req, 'batches', 'export');
  const tags = await db.q('SELECT serial, uid, status, encoded_at FROM tag WHERE client_id = {{client}} AND batch_id = ?', [b.id]);
  const bySerial = new Map(tags.map((t) => [t.serial, t]));
  const rows = [];
  for (let n = b.serial_from; n <= b.serial_to; n++) {
    const serial = serialOf(b.serial_prefix, n);
    const t = bySerial.get(serial);
    rows.push({ serial, uid: t?.uid ?? null, status: t ? t.status : 'not encoded', encoded_at: t?.encoded_at ?? null });
  }
  await clientAudit(req, {
    action: 'Exported', module: 'batches', record: b.code, summary: `Serial list · ${plural(rows.length, 'serial')} · CSV`,
  });
  sendCsv(res, `batch-${b.code}-serials.csv`, [
    ['Serial', (r) => r.serial], ['Batch', () => b.code], ['Product', () => b.product_name], ['Key batch', () => b.key_batch_code],
    ['UID', (r) => r.uid], ['Status', (r) => r.status], ['Encoded', (r) => r.encoded_at],
  ], rows);
});

function readBatch(body, partial = false) {
  const b = body ?? {};
  const pick = (k) => !partial || k in b;
  const out = {};
  if (pick('product_id')) { out.product_id = idOf(b.product_id); check([[out.product_id, 'product_id', 'Choose a product']]); }
  if (pick('code')) {
    out.code = str(b.code, 40);
    check([[out.code, 'code', 'Enter a batch code'], [out.code.length <= 20, 'code', 'Use up to 20 characters']]);
  }
  if (pick('quantity')) {
    out.quantity = Number(b.quantity);
    check([[b.quantity !== '' && b.quantity != null && Number.isInteger(out.quantity) && out.quantity > 0, 'quantity', 'Enter a quantity'],
      [out.quantity <= 10000, 'quantity', 'A batch can hold up to 10,000 tags']]);
  }
  if (pick('serial_prefix')) {
    out.serial_prefix = str(b.serial_prefix, 20).toUpperCase();
    check([[out.serial_prefix, 'serial_prefix', 'Enter a prefix'], [/^[A-Z0-9]{1,8}$/.test(out.serial_prefix), 'serial_prefix', 'Use up to 8 letters or digits']]);
  }
  if (pick('made_on')) {
    out.made_on = b.made_on;
    const maxDay = new Date(Date.now() + 366 * 86400_000).toISOString().slice(0, 10);
    check([[isDay(out.made_on), 'made_on', 'Choose a date'],
      [out.made_on >= '2000-01-01' && out.made_on <= maxDay, 'made_on', 'Choose a date between 2000 and a year from today']]);
  }
  if (pick('key_batch_id')) out.key_batch_id = b.key_batch_id == null || b.key_batch_id === '' ? null : idOf(b.key_batch_id) ?? -1;
  return out;
}
const BATCH_CODE_TAKEN = 'Another batch already uses this code';

router.post('/batches', can('batches', 'create'), async (req, res) => {
  const v = readBatch(req.body);
  const db0 = scoped(req);
  const own = ownScope(req, 'created_by');
  const product = await db0.one(`SELECT id, name FROM product WHERE client_id = {{client}} AND id = ?${own.sql}`, [v.product_id, ...own.args]);
  if (!product) throw bad('product_id', 'Choose a product');
  if (v.key_batch_id == null) {
    const act = await db0.q("SELECT id FROM key_batch WHERE client_id = {{client}} AND status = 'active'");
    if (act.length === 1) v.key_batch_id = act[0].id;
  }
  if (!v.key_batch_id || v.key_batch_id < 0) throw bad('key_batch_id', 'Choose a key batch');
  const id = await tx(async (t) => {
    const db = scoped(req, t);
    const kb = await db.one('SELECT id, code, capacity, used, status FROM key_batch WHERE client_id = {{client}} AND id = ? FOR UPDATE', [v.key_batch_id]);
    if (!kb || kb.status === 'retired') throw bad('key_batch_id', 'Choose a key batch');
    if (kb.used + v.quantity > kb.capacity) {
      throw bad('quantity', `Key batch ${kb.code} has room for ${Math.max(0, kb.capacity - kb.used).toLocaleString('en-US')} more tags`);
    }
    if (await db.one('SELECT id FROM batch WHERE client_id = {{client}} AND code = ?', [v.code])) throw conflict(BATCH_CODE_TAKEN, 'code');
    // Lock this prefix's batches so two creates can't get the same range.
    const last = await db.one('SELECT COALESCE(MAX(serial_to), 0) AS n FROM batch WHERE client_id = {{client}} AND serial_prefix = ? FOR UPDATE', [v.serial_prefix]);
    const from = num(last?.n) + 1;
    const to = from + v.quantity - 1;
    if (to > 999999) throw bad('serial_prefix', 'This prefix has run out of serials. Use a new prefix');
    const r = await db.q(
      `INSERT INTO batch (client_id, product_id, key_batch_id, code, quantity, serial_prefix, serial_from, serial_to, made_on, created_by)
       VALUES ({{client}},?,?,?,?,?,?,?,?,?)`,
      [product.id, kb.id, v.code, v.quantity, v.serial_prefix, from, to, v.made_on, meId(req)]).catch((e) => dupGuard(e, BATCH_CODE_TAKEN, 'code'));
    await db.q("UPDATE key_batch SET used = used + ?, status = IF(used >= capacity, 'full', status) WHERE client_id = {{client}} AND id = ?", [v.quantity, kb.id]);
    return r.insertId;
  });
  const item = await getBatch(req, db0, id);
  await clientAudit(req, {
    action: 'Created', module: 'batches', record: item.code,
    summary: `Batch of ${plural(item.quantity, 'tag')} for ${item.product_name} · ${item.first_serial} to ${item.last_serial}`,
    changes: diff({}, item, { product_name: 'Product', quantity: 'Quantity', first_serial: 'First serial', last_serial: 'Last serial', made_on: 'Made on', key_batch_code: 'Key batch' }),
  });
  res.status(201).json({ item });
});

router.patch('/batches/:id', can('batches', 'edit'), async (req, res) => {
  const db0 = scoped(req);
  const before = await getBatch(req, db0, req.params.id);
  const v = readBatch(req.body, true);
  delete v.key_batch_id; delete v.serial_prefix; // fixed once created
  if ('product_id' in v && v.product_id !== before.product_id) {
    if (before.encoded) throw conflict('Tags in this batch are already encoded, so its product can’t change.', 'product_id');
    const own = ownScope(req, 'created_by');
    if (!(await db0.one(`SELECT id FROM product WHERE client_id = {{client}} AND id = ?${own.sql}`, [v.product_id, ...own.args]))) throw bad('product_id', 'Choose a product');
  }
  await tx(async (t) => {
    const db = scoped(req, t);
    const cur = await db.one('SELECT * FROM batch WHERE client_id = {{client}} AND id = ? FOR UPDATE', [before.id]);
    const set = {};
    if (v.code && v.code !== cur.code) {
      if (await db.one('SELECT id FROM batch WHERE client_id = {{client}} AND code = ? AND id <> ?', [v.code, cur.id])) throw conflict(BATCH_CODE_TAKEN, 'code');
      set.code = v.code;
    }
    if (v.made_on && v.made_on !== day(cur.made_on)) set.made_on = v.made_on;
    if (v.product_id && v.product_id !== cur.product_id) set.product_id = v.product_id;
    if (v.quantity && v.quantity !== cur.quantity) {
      if (before.encoded) throw conflict('Tags in this batch are already encoded, so its quantity can’t change.', 'quantity');
      const later = await db.one('SELECT id FROM batch WHERE client_id = {{client}} AND serial_prefix = ? AND serial_from > ? LIMIT 1', [cur.serial_prefix, cur.serial_to]);
      if (later) throw conflict('A later batch already uses the next serials, so this quantity can’t change.', 'quantity');
      const kb = await db.one('SELECT id, code, capacity, used FROM key_batch WHERE client_id = {{client}} AND id = ? FOR UPDATE', [cur.key_batch_id]);
      const delta = v.quantity - cur.quantity;
      if (kb.used + delta > kb.capacity) throw bad('quantity', `Key batch ${kb.code} has room for ${Math.max(0, kb.capacity - kb.used).toLocaleString('en-US')} more tags`);
      await db.q("UPDATE key_batch SET used = used + ?, status = IF(used >= capacity, 'full', IF(status = 'full', 'active', status)) WHERE client_id = {{client}} AND id = ?", [delta, kb.id]);
      set.quantity = v.quantity;
      set.serial_to = cur.serial_from + v.quantity - 1;
    }
    const keys = Object.keys(set);
    if (keys.length) {
      await db.q(`UPDATE batch SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE client_id = {{client}} AND id = ?`, [...keys.map((k) => set[k]), cur.id])
        .catch((e) => dupGuard(e, BATCH_CODE_TAKEN, 'code'));
    }
  });
  const item = await getBatch(req, db0, before.id);
  const changes = diff(before, item, { code: 'Batch code', product_name: 'Product', quantity: 'Quantity', last_serial: 'Last serial', made_on: 'Made on' });
  if (changes.length) await clientAudit(req, { action: 'Edited', module: 'batches', record: item.code, summary: `Changed ${changes.map((c) => c[0].toLowerCase()).join(', ')}`, changes });
  res.json({ item });
});

router.delete('/batches/:id', can('batches', 'delete'), async (req, res) => {
  const db0 = scoped(req);
  const b = await getBatch(req, db0, req.params.id);
  await tx(async (t) => {
    const db = scoped(req, t);
    const cur = await db.one('SELECT id, key_batch_id, quantity FROM batch WHERE client_id = {{client}} AND id = ? FOR UPDATE', [b.id]);
    if (!cur) throw notFound();
    const enc = await db.one('SELECT COUNT(*) AS n FROM tag WHERE client_id = {{client}} AND batch_id = ?', [cur.id]);
    if (num(enc?.n)) throw conflict('Tags in this batch are already encoded, so it can’t be deleted.');
    const run = await db.one("SELECT id FROM encode_run WHERE client_id = {{client}} AND batch_id = ? AND status = 'open' LIMIT 1", [cur.id]);
    if (run) throw conflict('A station is encoding this batch right now, so it can’t be deleted.');
    await db.q('DELETE FROM batch WHERE client_id = {{client}} AND id = ?', [cur.id]);
    await db.q("UPDATE key_batch SET used = GREATEST(0, used - ?), status = IF(status = 'full', 'active', status) WHERE client_id = {{client}} AND id = ?", [cur.quantity, cur.key_batch_id]);
  });
  await clientAudit(req, { action: 'Deleted', module: 'batches', record: b.code, summary: `Batch of ${plural(b.quantity, 'tag')} for ${b.product_name} · nothing encoded` });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- tags

const TAG_SQL = `SELECT t.id, t.serial, t.uid, t.status, t.batch_id, b.code AS batch_code, b.product_id, p.name AS product_name, k.code AS key_batch_code,
    t.encoded_at, t.taps, t.last_counter, t.first_tap_at, t.last_tap_at, t.voided_at,
    (SELECT w.created_at FROM warranty w WHERE w.client_id = {{client}} AND w.tag_id = t.id ORDER BY w.id DESC LIMIT 1) AS warranty_at
  FROM tag t
  JOIN batch b ON b.id = t.batch_id AND b.client_id = {{client}}
  JOIN product p ON p.id = b.product_id AND p.client_id = {{client}}
  JOIN key_batch k ON k.id = b.key_batch_id AND k.client_id = {{client}}
  WHERE t.client_id = {{client}}`;
const tagItem = (r) => ({
  id: r.id, serial: r.serial, uid: r.uid, status: r.status, batch_id: r.batch_id, batch_code: r.batch_code, product_id: r.product_id,
  product_name: r.product_name, key_batch_code: r.key_batch_code, encoded_at: r.encoded_at, taps: num(r.taps), first_tap_at: r.first_tap_at,
  last_tap_at: r.last_tap_at, voided_at: r.voided_at, warranty: r.warranty_at ? { registered_at: r.warranty_at } : null,
});

async function getTag(db, serial) {
  const s = str(serial, 20).toUpperCase();
  if (!s) throw notFound();
  const r = await db.one(`${TAG_SQL} AND t.serial = ?`, [s]);
  if (!r) throw notFound();
  return r;
}

router.get('/tags', can('tags'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  const q = str(req.query.q, 60);
  if (q) w.add('(y.serial LIKE ? OR y.uid LIKE ?)', like(q.toUpperCase()), like(q.toUpperCase()));
  if (['active', 'void'].includes(req.query.status)) w.add('y.status = ?', req.query.status);
  const batchId = idOf(req.query.batch_id ?? req.query.batch);
  if (batchId) w.add('y.batch_id = ?', batchId);
  const productId = idOf(req.query.product_id ?? req.query.product);
  if (productId) w.add('y.product_id = ?', productId);
  if (req.query.warranty === 'none') w.add('y.warranty_at IS NULL');
  if (req.query.warranty === 'registered') w.add('y.warranty_at IS NOT NULL');
  const minTaps = Number(req.query.taps_min ?? req.query.min_taps);
  if (minTaps > 0) w.add('y.taps >= ?', minTaps);
  const p = listParams(req);
  if (p.from) w.add('y.first_tap_at >= ?', p.from);
  if (p.to) w.add('y.first_tap_at <= ?', p.to);
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${TAG_SQL}) y WHERE 1=1${w.sql()}`, args: w.args,
    sortable: { serial: 'x.serial', taps: 'x.taps', first_tap_at: 'x.first_tap_at', last_tap_at: 'x.last_tap_at', encoded_at: 'x.encoded_at', batch_code: 'x.batch_code', status: 'x.status' }, defaultSort: 'encoded_at',
    map: tagItem,
    csv: {
      module: 'tags', file: 'tags', noun: 'tag',
      columns: [['Serial', (r) => r.serial], ['UID', (r) => r.uid], ['Batch', (r) => r.batch_code], ['Product', (r) => r.product_name], ['Status', (r) => r.status],
        ['Taps', (r) => r.taps], ['First tap', (r) => r.first_tap_at], ['Last tap', (r) => r.last_tap_at], ['Encoded', (r) => r.encoded_at],
        ['Warranty', (r) => (r.warranty ? r.warranty.registered_at : 'None')]],
    },
  });
  sendList(res, out);
});

router.get('/tags/:serial', can('tags'), async (req, res) => {
  const db = scoped(req);
  const r = await getTag(db, req.params.serial);
  const w = await db.one(
    'SELECT name, mobile, city, bought_on, shop, created_at FROM warranty WHERE client_id = {{client}} AND tag_id = ? ORDER BY id DESC LIMIT 1', [r.id]);
  const item = tagItem(r);
  item.warranty = w ? { name: w.name, mobile: w.mobile, city: w.city, bought_on: day(w.bought_on), shop: w.shop, registered_at: w.created_at } : null;
  res.json({ item });
});

router.get('/tags/:serial/taps', can('tags'), async (req, res) => {
  const db = scoped(req);
  const t = await getTag(db, req.params.serial);
  const out = await runList(req, res, db, {
    sql: `${SCAN_SQL} AND s.tag_id = ?`, args: [t.id],
    sortable: { at: 'x.at', counter: 'x.counter' }, defaultSort: 'at',
    map: (r) => ({ ...scanItem(r), page_shown: r.viewed_at ? 'Shown once, then neutral' : 'Not opened' }),
    csv: {
      module: 'tags', file: `taps-${t.serial}`, noun: 'tap',
      columns: [['Time', (r) => r.at], ['Counter', (r) => r.counter], ['Result', (r) => r.result], ['Detail', (r) => r.reason], ['City', (r) => r.city], ['Country', (r) => r.country]],
    },
  });
  sendList(res, out);
});

router.post('/tags/:serial/void', can('tags', 'edit'), async (req, res) => {
  const db = scoped(req);
  const t = await getTag(db, req.params.serial);
  if (t.status === 'void') throw conflict('This tag is already void.');
  const reason = optStr(req.body?.reason, 200);
  await db.q("UPDATE tag SET status = 'void', voided_at = NOW(3), voided_by = ? WHERE client_id = {{client}} AND id = ?", [meId(req), t.id]);
  await clientAudit(req, {
    action: 'Edited', module: 'tags', record: t.serial, summary: `Marked void${reason ? ` · ${reason}` : ''}`,
    changes: [['Status', 'active', 'void']],
  });
  res.json({ item: tagItem(await getTag(db, t.serial)) });
});

// ---------------------------------------------------------------- scans

router.get('/scans', can('scans'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  const q = str(req.query.q, 60);
  if (q) w.add('(y.serial LIKE ? OR y.reason LIKE ? OR y.key_batch_code LIKE ? OR y.product_name LIKE ?)', like(q), like(q), like(q), like(q));
  if (['genuine', 'not_genuine', 'link_used'].includes(req.query.result)) w.add('y.result = ?', req.query.result);
  if (idOf(req.query.batch_id)) w.add('y.batch_id = ?', idOf(req.query.batch_id));
  if (qval(req, 'key_batch')) w.add('y.key_batch_code = ?', String(req.query.key_batch).toUpperCase());
  const p = listParams(req);
  if (p.from) w.add('y.at >= ?', p.from);
  if (p.to) w.add('y.at <= ?', p.to);
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${SCAN_SQL}) y WHERE 1=1${w.sql()}`, args: w.args,
    sortable: { at: 'x.at', result: 'x.result', serial: 'x.serial' }, defaultSort: 'at',
    map: scanItem,
    csv: {
      module: 'scans', file: 'scans', noun: 'scan',
      columns: [['Time', (r) => r.at], ['Tag', (r) => r.serial ?? 'Unknown tag'], ['Product', (r) => r.product_name], ['Counter', (r) => r.counter],
        ['Result', (r) => r.result], ['Detail', (r) => r.reason], ['Key batch', (r) => r.key_batch_code], ['City', (r) => r.city], ['Country', (r) => r.country]],
    },
  });
  sendList(res, out);
});

// ---------------------------------------------------------------- alerts

const ALERT_SQL = `SELECT a.id, s.at, a.type, a.status, a.scan_id, t.serial, p.name AS product_name, s.reason, s.key_batch_code, s.counter,
    a.checked_at, COALESCE(cu.name, cs.name) AS checked_by_name
  FROM alert a
  JOIN scan s ON s.id = a.scan_id AND s.client_id = {{client}}
  LEFT JOIN tag t ON t.id = s.tag_id AND t.client_id = {{client}}
  LEFT JOIN batch b ON b.id = t.batch_id AND b.client_id = {{client}}
  LEFT JOIN product p ON p.id = b.product_id AND p.client_id = {{client}}
  LEFT JOIN user cu ON cu.id = a.checked_by AND cu.client_id = {{client}}
  LEFT JOIN staff cs ON cs.id = a.checked_by_staff
  WHERE a.client_id = {{client}}`;
const alertItem = (r) => ({
  id: r.id, at: r.at, type: r.type, status: r.status, scan_id: r.scan_id, serial: r.serial ?? null, product_name: r.product_name ?? null,
  reason: r.reason, key_batch_code: r.key_batch_code, counter: r.counter, checked_by_name: r.checked_by_name ?? null, checked_at: r.checked_at,
});

router.get('/alerts', can('alerts'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  const status = req.query.status === 'checked' ? 'checked' : req.query.status === 'all' ? null : 'open';
  if (status) w.add('y.status = ?', status);
  if (['not_genuine', 'link_used'].includes(req.query.type)) w.add('y.type = ?', req.query.type);
  if (qval(req, 'key_batch')) w.add('y.key_batch_code = ?', String(req.query.key_batch).toUpperCase());
  const q = str(req.query.q, 60);
  if (q) w.add('(y.serial LIKE ? OR y.reason LIKE ? OR y.key_batch_code LIKE ?)', like(q), like(q), like(q));
  const p = listParams(req);
  if (p.from) w.add('y.at >= ?', p.from);
  if (p.to) w.add('y.at <= ?', p.to);
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${ALERT_SQL}) y WHERE 1=1${w.sql()}`, args: w.args,
    sortable: { at: 'x.at', type: 'x.type' }, defaultSort: 'at',
    map: alertItem,
    csv: {
      module: 'alerts', file: 'alerts', noun: 'alert',
      columns: [['Time', (r) => r.at], ['Type', (r) => r.type], ['Status', (r) => r.status], ['Tag', (r) => r.serial], ['Product', (r) => r.product_name],
        ['Detail', (r) => r.reason], ['Key batch', (r) => r.key_batch_code], ['Checked by', (r) => r.checked_by_name], ['Checked at', (r) => r.checked_at]],
    },
  });
  if (out?.items) {
    const c = await db.one("SELECT SUM(status = 'open') AS open, SUM(status = 'checked') AS checked FROM alert WHERE client_id = {{client}}");
    out.counts = { open: num(c?.open), checked: num(c?.checked) };
  }
  sendList(res, out);
});

router.post('/alerts/check', can('alerts', 'approve'), async (req, res) => {
  const db = scoped(req);
  const all = req.body?.all === true;
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(idOf).filter(Boolean))].slice(0, 1000) : [];
  check([[all || ids.length, 'ids', 'Choose at least one alert']]);
  const rows = await db.q(
    `SELECT a.id, a.type, s.key_batch_code FROM alert a JOIN scan s ON s.id = a.scan_id AND s.client_id = {{client}}
     WHERE a.client_id = {{client}} AND a.status = 'open'${all ? '' : ' AND a.id IN (?)'}`, all ? [] : [ids]);
  if (rows.length) {
    await db.q(
      `UPDATE alert SET status = 'checked', checked_at = NOW(3), checked_by = ?, checked_by_staff = ?
       WHERE client_id = {{client}} AND status = 'open' AND id IN (?)`,
      [meId(req), req.user ? null : req.staff.id, rows.map((r) => r.id)]);
    const kbs = [...new Set(rows.map((r) => r.key_batch_code).filter(Boolean))];
    const types = [...new Set(rows.map((r) => (r.type === 'not_genuine' ? 'Not genuine' : 'Link already used')))];
    await clientAudit(req, {
      action: 'Approved', module: 'alerts', record: [plural(rows.length, 'alert'), ...kbs].join(' · ').slice(0, 120),
      summary: `Marked ${rows.length} ${types.join(' and ')} ${rows.length === 1 ? 'alert' : 'alerts'} as checked`,
    });
  }
  res.json({ ok: true, checked: rows.length });
});

// ---------------------------------------------------------------- users

const USER_SQL = `SELECT u.id, u.name, u.email, u.phone, u.role_id, r.name AS role_name, r.locked AS role_locked, r.scope AS role_scope,
    u.status, u.last_sign_in_at, u.invited_at, u.invite_expires_at, (u.totp_secret_enc IS NOT NULL) AS two_factor,
    u.locked_until, u.failed_logins, u.created_at
  FROM user u JOIN role r ON r.id = u.role_id AND r.client_id = {{client}}
  WHERE u.client_id = {{client}}`;
const userItem = (r) => ({
  id: r.id, name: r.name, email: r.email, phone: r.phone, role: { id: r.role_id, name: r.role_name, locked: bool(r.role_locked) },
  status: r.status, last_sign_in_at: r.last_sign_in_at, invited_at: r.invited_at, invite_expires_at: r.invite_expires_at,
  two_factor: bool(r.two_factor), locked_until: r.locked_until, failed_logins: num(r.failed_logins), created_at: r.created_at,
});

async function getUser(db, id) {
  const uid = idOf(id);
  if (!uid) throw notFound();
  const r = await db.one(`${USER_SQL} AND u.id = ?`, [uid]);
  if (!r) throw notFound();
  return r;
}

/** True when `u` is an active Client admin and nobody else is. */
async function isLastAdmin(db, u) {
  if (!bool(u.role_locked) || u.status !== 'active') return false;
  const o = await db.one(
    `SELECT COUNT(*) AS n FROM user u JOIN role r ON r.id = u.role_id AND r.client_id = {{client}}
     WHERE u.client_id = {{client}} AND r.locked = 1 AND u.status = 'active' AND u.id <> ?`, [u.id]);
  return num(o?.n) === 0;
}
const LAST_ADMIN = 'There must be at least one active Client admin.';
const SELF_RULE = 'You can’t change your own role, suspend or delete yourself. Another Client admin has to.';

async function selfBlocked(req, u, what) {
  await clientAudit(req, { action: what, module: 'users', record: u.name, summary: `Tried to ${what.toLowerCase()} their own account. Blocked: ${SELF_RULE}`, result: 'blocked' });
  throw blocked(SELF_RULE);
}

async function sendInvite(req, db, u) {
  const token = randomToken();
  await db.q(
    `UPDATE user SET invite_token_hash = ?, invite_expires_at = DATE_ADD(NOW(3), INTERVAL 7 DAY), invited_at = NOW(3)
     WHERE client_id = {{client}} AND id = ?`, [sha256(token), u.id]);
  await sendMail('invite', u.email, { name: u.name, client_name: req.clientName, inviter: req.actor.name, link: webUrl(`/invite/${token}`) });
}

async function roleInClient(db, id) {
  const rid = idOf(id);
  return rid ? db.one('SELECT id, name, locked, scope FROM role WHERE client_id = {{client}} AND id = ?', [rid]) : null;
}

/** Only a Client admin (or iinovon staff) can make someone a Client admin. */
async function assertCanGrant(req, role) {
  if (!bool(role.locked) || !req.user || bool(req.user.role_locked)) return;
  await clientAudit(req, { action: 'Role changed', module: 'users', record: role.name, summary: 'Tried to give someone the Client admin role. Blocked: only a Client admin can', result: 'blocked' });
  throw blocked('Only a Client admin can make someone a Client admin.');
}

/** A Client admin (or iinovon staff): the only people who can act on Client admin accounts or grant beyond their own access. */
const isAdminActor = (req) => !req.user || bool(req.user.role_locked);

/** Permissions in `perms` that the signed-in user doesn't have themselves (labels). Empty for admins and staff. */
function beyondMine(req, perms, scope) {
  if (isAdminActor(req)) return [];
  const out = [];
  for (const m of MODULES) for (const a of MODULE_ACTIONS[m]) {
    if (perms?.[m]?.includes(a) && !has(req.perms, m, a)) out.push(`${MODULE_LABELS[m]} · ${ACTION_LABELS[a]}`);
  }
  if (scope === 'all' && req.scope === 'own') out.push('data scope: all');
  return out;
}

/** Nobody but a Client admin can hand out access they don't have (via a role or by giving someone a role). */
async function assertWithinMine(req, perms, scope, { action, module, record }) {
  const extra = beyondMine(req, perms, scope);
  if (!extra.length) return;
  await clientAudit(req, {
    action, module, record, result: 'blocked',
    summary: `Tried to grant access they don’t have: ${extra.join(', ')}`.slice(0, 500),
  });
  throw blocked('You can only give access that your own role has. Ask a Client admin for anything more.');
}

/** Only a Client admin (or iinovon staff) can change, suspend, reset or delete a Client admin's account. */
async function assertCanManage(req, u, what) {
  if (!bool(u.role_locked) || isAdminActor(req)) return;
  await clientAudit(req, { action: what, module: 'users', record: u.name, summary: `Tried this on a Client admin’s account (${u.email}). Blocked: only a Client admin can`, result: 'blocked' });
  throw blocked('Only a Client admin can change a Client admin’s account.');
}

async function rolePerms(db, roleId) {
  const rows = await db.q(
    'SELECT rp.module, rp.action FROM role_permission rp JOIN role r ON r.id = rp.role_id AND r.client_id = {{client}} WHERE rp.role_id = ?', [roleId]);
  const p = {};
  for (const r of rows) (p[r.module] ??= []).push(r.action);
  return p;
}

router.get('/users', can('users'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  const q = str(req.query.q, 120);
  if (q) w.add('(y.name LIKE ? OR y.email LIKE ?)', like(q), like(q));
  if (idOf(req.query.role_id)) w.add('y.role_id = ?', idOf(req.query.role_id));
  if (['invited', 'active', 'suspended', 'locked', 'deactivated'].includes(req.query.status)) w.add('y.status = ?', req.query.status);
  if (req.query.two_factor === 'on') w.add('y.two_factor = 1');
  if (req.query.two_factor === 'off') w.add('y.two_factor = 0');
  if (typeof req.query.ids === 'string' && req.query.ids) {
    const ids = req.query.ids.split(',').map(idOf).filter(Boolean);
    if (ids.length) w.add('y.id IN (?)', ids);
  }
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${USER_SQL}) y WHERE 1=1${w.sql()}`, args: w.args,
    sortable: { name: 'x.name', email: 'x.email', status: 'x.status', last_sign_in_at: 'x.last_sign_in_at', created_at: 'x.created_at' }, defaultSort: 'created_at',
    map: userItem,
    csv: {
      module: 'users', file: 'users', noun: 'user',
      columns: [['Name', (r) => r.name], ['Email', (r) => r.email], ['Phone', (r) => r.phone], ['Role', (r) => r.role.name], ['Status', (r) => r.status],
        ['Two-factor', (r) => (r.two_factor ? 'On' : 'Not set up')], ['Last sign-in', (r) => r.last_sign_in_at], ['Invited', (r) => r.invited_at]],
    },
  });
  if (out?.items) {
    out.items = out.items.map((u) => ({ ...u, me: u.id === meId(req) }));
    const roles = await db.q('SELECT id, name, description, locked, scope FROM role WHERE client_id = {{client}} ORDER BY locked DESC, builtin DESC, name');
    const pm = await permsFor(db, roles.map((r) => r.id));
    // grantable: whether the signed-in person may give this role to someone (Client admin only by admins; no more than their own access).
    out.roles = roles.map(({ scope, ...r }) => ({
      ...r, grantable: bool(r.locked) ? isAdminActor(req) : !beyondMine(req, pm.get(r.id), scope).length,
    }));
  }
  sendList(res, out);
});

router.post('/users', can('users', 'create'), async (req, res) => {
  const db = scoped(req);
  const name = str(req.body?.name, 120);
  const email = normEmail(req.body?.email);
  const phone = optStr(req.body?.phone, 30);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  check([
    [name, 'name', 'Enter their full name'],
    [email, 'email', 'Enter their email'],
    [isEmail(email), 'email', 'Enter a valid email address'],
    [passwordOk(password), 'password', passwordProblem(password)],
  ]);
  const role = await roleInClient(db, req.body?.role_id);
  if (!role) throw bad('role_id', 'Choose a role');
  if (await db.one('SELECT id FROM user WHERE client_id = {{client}} AND email = ?', [email])) {
    throw conflict('This email already has an account. Open it from the Users list instead', 'email');
  }
  await assertCanGrant(req, role);
  await assertWithinMine(req, await rolePerms(db, role.id), role.scope, { action: 'Created', module: 'users', record: name });
  // No invitation: the admin sets the password and the account is active at once.
  const r = await db.q(
    `INSERT INTO user (client_id, name, email, phone, role_id, status, password_hash, invited_by_user, invited_by_staff, created_at)
     VALUES ({{client}},?,?,?,?, 'active', ?, ?, ?, ?)`,
    [name, email, phone, role.id, await hashPassword(password), meId(req), req.user ? null : req.staff.id, new Date()])
    .catch((e) => dupGuard(e, 'This email already has an account. Open it from the Users list instead', 'email'));
  await clientAudit(req, { action: 'Created', module: 'users', record: name, summary: `${role.name} · ${email} · password set by admin`, changes: [['Role', null, role.name], ['Status', null, 'active']] });
  res.status(201).json({ item: userItem(await getUser(db, r.insertId)) });
});

router.get('/users/:id', can('users'), async (req, res) => {
  const db = scoped(req);
  const u = await getUser(db, req.params.id);
  const role = await db.one('SELECT id, name, description, scope, locked FROM role WHERE client_id = {{client}} AND id = ?', [u.role_id]);
  const perms = await db.q(
    'SELECT rp.module, rp.action FROM role_permission rp JOIN role r ON r.id = rp.role_id AND r.client_id = {{client}} WHERE rp.role_id = ?', [u.role_id]);
  const permissions = {};
  for (const p of perms) (permissions[p.module] ??= []).push(p.action);
  const activity = await db.q(
    `SELECT id, at, action, module, record, summary, result FROM audit
     WHERE client_id = {{client}} AND ((actor_type = 'user' AND actor_id = ?) OR (module = 'users' AND record = ?))
     ORDER BY id DESC LIMIT 10`, [u.id, u.name]);
  res.json({
    item: {
      ...userItem(u), me: u.id === meId(req),
      role: { id: role.id, name: role.name, description: role.description, scope: role.scope, locked: bool(role.locked), permissions },
    },
    sign_ins: await signIns(db, u.id),
    sessions: await sessionsOf(req, db, u.id),
    password_changes: await passwordChanges(db, u.email),
    activity,
  });
});

router.patch('/users/:id', can('users', 'edit'), async (req, res) => {
  const db = scoped(req);
  const u = await getUser(db, req.params.id);
  const b = req.body ?? {};
  const self = u.id === meId(req);
  // Everything is checked before anything is saved, so a bad field changes nothing.
  let newEmail = null;
  if ('email' in b && normEmail(b.email) !== u.email) {
    newEmail = normEmail(b.email);
    if (self) throw bad('email', 'Ask another Client admin to change your email.');
    check([
      [newEmail, 'email', 'Enter their email'],
      [isEmail(newEmail), 'email', 'Enter a valid email address'],
    ]);
    if (await db.one('SELECT id FROM user WHERE client_id = {{client}} AND email = ? AND id <> ?', [newEmail, u.id])) {
      throw conflict('This email already has an account. Open it from the Users list instead', 'email');
    }
  }
  const after = {};
  if ('name' in b) { after.name = str(b.name, 120); check([[after.name, 'name', 'Enter their full name']]); }
  if ('phone' in b) after.phone = optStr(b.phone, 30);
  const newPassword = typeof b.password === 'string' && b.password !== '' ? b.password : null;
  if (newPassword) {
    if (self) throw bad('password', 'Change your own password on My profile.');
    check([[passwordOk(newPassword), 'password', passwordProblem(newPassword)]]);
  }
  let role = null;
  if ('role_id' in b && idOf(b.role_id) !== u.role_id) {
    role = await roleInClient(db, b.role_id);
    if (!role) throw bad('role_id', 'Choose a role');
    if (self) {
      await clientAudit(req, { action: 'Role changed', module: 'users', record: u.name, summary: `Tried to change their own role to ${role.name}. Blocked: nobody can change their own role`, result: 'blocked' });
      throw blocked('You can’t change your own role. Another Client admin has to.');
    }
    if (!bool(role.locked) && (await isLastAdmin(db, u))) throw conflict(LAST_ADMIN, 'role_id');
    await assertCanGrant(req, role);
    await assertWithinMine(req, await rolePerms(db, role.id), role.scope, { action: 'Role changed', module: 'users', record: u.name });
  }
  const changes = diff(u, after, { name: 'Full name', phone: 'Phone' });
  if (newEmail) changes.push(['Email', u.email, newEmail]);
  if (role || changes.length || newPassword) await assertCanManage(req, u, role ? 'Role changed' : newPassword ? 'Password set by admin' : 'Edited');

  if (role) {
    await db.q('UPDATE user SET role_id = ? WHERE client_id = {{client}} AND id = ?', [role.id, u.id]);
    await clientAudit(req, { action: 'Role changed', module: 'users', record: u.name, summary: `${u.role_name} → ${role.name}`, changes: [['Role', u.role_name, role.name]] });
  }
  if (changes.length) {
    await db.q('UPDATE user SET name = ?, phone = ?, email = ? WHERE client_id = {{client}} AND id = ?',
      [after.name ?? u.name, 'phone' in after ? after.phone : u.phone, newEmail ?? u.email, u.id])
      .catch((e) => dupGuard(e, 'This email already has an account. Open it from the Users list instead', 'email'));
    // A new sign-in email ends their sessions: they sign in again with it.
    if (newEmail) await endSessions({ user_id: u.id, realm: 'client' });
    await clientAudit(req, {
      action: 'Edited', module: 'users', record: after.name ?? u.name,
      summary: newEmail ? `Profile edited · sign-in email changed · ${u.name} signed out everywhere` : 'Profile edited', changes,
    });
  }
  // A new password set by the admin (optional). Their devices are signed out; your own password is changed on My profile.
  if (newPassword) {
    const full = await db.one('SELECT password_hash, password_history FROM user WHERE client_id = {{client}} AND id = ?', [u.id]);
    await db.q("UPDATE user SET password_hash = ?, password_history = ?, failed_logins = 0, locked_until = NULL, status = IF(status = 'invited', 'active', status) WHERE client_id = {{client}} AND id = ?",
      [await hashPassword(newPassword), JSON.stringify(nextHistory(full.password_hash, full.password_history)), u.id]);
    await endSessions({ user_id: u.id, realm: 'client' });
    await clientAudit(req, { action: 'Password set by admin', module: 'users', record: newEmail ?? u.email, summary: `${u.name} signed out everywhere` });
  }
  res.json({ item: userItem(await getUser(db, u.id)) });
});

const USER_ACTION_PERM = {
  resend: 'create', 'cancel-invite': 'delete', 'force-reset': 'edit', 'sign-out-all': 'edit', suspend: 'edit',
  unlock: 'edit', deactivate: 'edit', reactivate: 'edit', delete: 'delete',
};

const USER_ACTION_LABEL = { resend: 'Invitation resent', 'cancel-invite': 'Invitation cancelled', 'force-reset': 'Password reset forced', 'sign-out-all': 'Signed out everywhere', suspend: 'Suspended', unlock: 'Unlocked', deactivate: 'Deactivated', reactivate: 'Reactivated', delete: 'Deleted' };

/** One row action. Throws HttpError when it doesn't apply. Returns a short message. */
async function userAction(req, db, action, u, body = {}) {
  const me = u.id === meId(req);
  const status = (s, msg) => { if (!s.includes(u.status)) throw conflict(msg); };
  const guard = () => assertCanManage(req, u, USER_ACTION_LABEL[action] ?? action);
  // Suspend, deactivate and delete check the last-admin rule first (clearer message), then this.
  if (!['suspend', 'deactivate', 'delete'].includes(action)) await guard();
  switch (action) {
    case 'resend': {
      status(['invited'], 'Only invited people can get a new invitation.');
      await sendInvite(req, db, u);
      await clientAudit(req, { action: 'Invitation resent', module: 'users', record: u.name, summary: `New link sent to ${u.email} · the old link no longer works` });
      return `New invitation sent to ${u.email}. The old link no longer works`;
    }
    case 'cancel-invite': {
      status(['invited'], 'Only an open invitation can be cancelled.');
      await db.q("DELETE FROM user WHERE client_id = {{client}} AND id = ? AND status = 'invited'", [u.id]);
      await clientAudit(req, { action: 'Invitation cancelled', module: 'users', record: u.name, summary: `Invitation to ${u.email} cancelled` });
      return `Invitation to ${u.email} cancelled`;
    }
    case 'force-reset': {
      if (me) throw conflict('Use My profile to change your own password.');
      status(['active', 'locked'], 'Only active or locked accounts can be reset.');
      const full = await db.one('SELECT password_hash, password_history FROM user WHERE client_id = {{client}} AND id = ?', [u.id]);
      // The current password stops working now; the old hash moves to history so it can't be chosen again.
      await db.q('UPDATE user SET password_hash = NULL, password_history = ? WHERE client_id = {{client}} AND id = ?',
        [JSON.stringify(nextHistory(full.password_hash, full.password_history)), u.id]);
      await endSessions({ user_id: u.id, realm: 'client' });
      await issueClientReset(u);
      await clientAudit(req, { action: 'Password reset forced', module: 'users', record: u.email, summary: `Admin forced reset · link emailed · ${u.name} signed out everywhere` });
      return `Reset link sent to ${u.email}`;
    }
    case 'sign-out-all': {
      await endSessions({ user_id: u.id, realm: 'client', exceptId: me ? req.session.id : null });
      await clientAudit(req, { action: 'Signed out everywhere', module: 'users', record: u.name, summary: me ? 'Every device except this one' : 'Every device' });
      return 'Signed out of all devices';
    }
    case 'suspend': {
      if (me) await selfBlocked(req, u, 'Suspend');
      status(['active', 'locked'], 'Only active accounts can be suspended.');
      if (await isLastAdmin(db, u)) throw conflict(LAST_ADMIN);
      await guard();
      const reason = optStr(body.reason, 120);
      await db.q("UPDATE user SET status = 'suspended' WHERE client_id = {{client}} AND id = ?", [u.id]);
      await endSessions({ user_id: u.id, realm: 'client' });
      await clientAudit(req, { action: 'Suspended', module: 'users', record: u.name, summary: reason ? `Suspended: ${reason}` : 'Suspended', changes: [['Status', u.status, 'suspended']] });
      return `${u.name} suspended`;
    }
    case 'unlock': {
      const locked = u.status === 'locked' || (u.locked_until && new Date(u.locked_until) > new Date());
      if (!locked) throw conflict('This account isn’t locked.');
      await db.q("UPDATE user SET status = IF(status = 'locked', 'active', status), locked_until = NULL, failed_logins = 0 WHERE client_id = {{client}} AND id = ?", [u.id]);
      await clientAudit(req, { action: 'Unlocked', module: 'users', record: u.name, summary: 'Can sign in again', changes: [['Status', u.status, u.status === 'locked' ? 'active' : u.status]] });
      return `${u.name} can sign in again`;
    }
    case 'deactivate': {
      if (me) await selfBlocked(req, u, 'Deactivate');
      status(['active', 'suspended', 'locked'], 'This account is already deactivated.');
      if (await isLastAdmin(db, u)) throw conflict(LAST_ADMIN);
      await guard();
      await db.q("UPDATE user SET status = 'deactivated' WHERE client_id = {{client}} AND id = ?", [u.id]);
      await endSessions({ user_id: u.id, realm: 'client' });
      await clientAudit(req, { action: 'Deactivated', module: 'users', record: u.name, summary: 'Signed out and can’t sign in', changes: [['Status', u.status, 'deactivated']] });
      return `${u.name} deactivated`;
    }
    case 'reactivate': {
      status(['suspended', 'deactivated'], 'Only suspended or deactivated accounts can be reactivated.');
      await db.q("UPDATE user SET status = 'active', failed_logins = 0, locked_until = NULL WHERE client_id = {{client}} AND id = ?", [u.id]);
      await clientAudit(req, { action: 'Reactivated', module: 'users', record: u.name, summary: 'Can sign in again', changes: [['Status', u.status, 'active']] });
      return `${u.name} is active again`;
    }
    case 'delete': {
      if (me) await selfBlocked(req, u, 'Delete');
      if (await isLastAdmin(db, u)) throw conflict(LAST_ADMIN);
      await guard();
      if (body.confirm_email != null && normEmail(body.confirm_email) !== u.email) throw bad('confirm_email', `That doesn’t match ${u.email}`);
      await endSessions({ user_id: u.id, realm: 'client' });
      await db.q("DELETE ap FROM auth_pending ap JOIN user u ON u.id = ap.user_id AND u.client_id = {{client}} WHERE ap.realm = 'client' AND ap.user_id = ?", [u.id]);
      await db.q('DELETE FROM user WHERE client_id = {{client}} AND id = ?', [u.id]);
      await clientAudit(req, { action: 'Deleted', module: 'users', record: u.name, summary: `${u.email} · was ${u.role_name}, ${u.status}` });
      return `${u.name} deleted`;
    }
    default:
      throw notFound();
  }
}

router.delete('/users/:id', can('users', 'delete'), async (req, res) => {
  const db = scoped(req);
  const u = await getUser(db, req.params.id);
  res.json({ ok: true, message: await userAction(req, db, 'delete', u, req.body ?? {}) });
});

router.post('/users/bulk', can('users'), async (req, res) => {
  const action = String(req.body?.action ?? '');
  if (!['resend', 'sign-out-all', 'suspend', 'reactivate'].includes(action)) throw bad('action', 'Choose an action');
  await need(req, 'users', USER_ACTION_PERM[action]);
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(idOf).filter(Boolean))].slice(0, 500) : [];
  check([[ids.length, 'ids', 'Choose at least one person']]);
  const db = scoped(req);
  const done = [], skipped = [];
  for (const id of ids) {
    try {
      const u = await getUser(db, id);
      await userAction(req, db, action, u, req.body ?? {});
      done.push(id);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      skipped.push({ id, message: e.message });
    }
  }
  res.json({ ok: true, done: done.length, done_ids: done, skipped });
});

router.post('/users/:id/:action', async (req, res, next) => {
  const perm = USER_ACTION_PERM[req.params.action];
  if (!perm || req.params.action === 'delete') return next();
  await need(req, 'users', perm);
  const db = scoped(req);
  const u = await getUser(db, req.params.id);
  res.json({ ok: true, message: await userAction(req, db, req.params.action, u, req.body ?? {}) });
});

// ---------------------------------------------------------------- roles

const roleItem = (r, permissions) => ({
  id: r.id, name: r.name, description: r.description, builtin: bool(r.builtin), locked: bool(r.locked), scope: r.scope,
  permissions, users_count: num(r.users_count), created_at: r.created_at,
});
const ROLE_SQL = `SELECT r.*, (SELECT COUNT(*) FROM user u WHERE u.client_id = {{client}} AND u.role_id = r.id) AS users_count
  FROM role r WHERE r.client_id = {{client}}`;

async function permsFor(db, ids) {
  const m = new Map(ids.map((id) => [id, {}]));
  if (!ids.length) return m;
  const rows = await db.q(
    'SELECT rp.role_id, rp.module, rp.action FROM role_permission rp JOIN role r ON r.id = rp.role_id AND r.client_id = {{client}} WHERE rp.role_id IN (?)', [ids]);
  for (const r of rows) (m.get(r.role_id)[r.module] ??= []).push(r.action);
  // Keep actions in matrix order.
  for (const p of m.values()) for (const k of Object.keys(p)) p[k] = MODULE_ACTIONS[k] ? MODULE_ACTIONS[k].filter((a) => p[k].includes(a)) : p[k];
  return m;
}
async function getRole(db, id) {
  const rid = idOf(id);
  if (!rid) throw notFound();
  const r = await db.one(`${ROLE_SQL} AND r.id = ?`, [rid]);
  if (!r) throw notFound();
  return roleItem(r, (await permsFor(db, [r.id])).get(r.id));
}

function permChanges(before, after) {
  const out = [];
  for (const m of MODULES) for (const a of MODULE_ACTIONS[m]) {
    const b = !!before?.[m]?.includes(a), n = !!after?.[m]?.includes(a);
    if (b !== n) out.push([`${MODULE_LABELS[m]} · ${ACTION_LABELS[a]}`, b ? 'Yes' : 'No', n ? 'Yes' : 'No']);
  }
  return out;
}
const SCOPE_LABEL = { all: 'All of this client’s data', own: 'Only records they created' };

function readRole(body, partial = false) {
  const b = body ?? {};
  const out = {};
  if (!partial || 'name' in b) {
    out.name = str(b.name, 60);
    check([[out.name, 'name', 'Name the role'], [out.name.length <= 40, 'name', 'Name the role']]);
  }
  if (!partial || 'description' in b) out.description = optStr(b.description, 255);
  if (!partial || 'scope' in b) {
    out.scope = b.scope ?? 'all';
    check([[['all', 'own'].includes(out.scope), 'scope', 'Choose what data this role can see']]);
  }
  if (!partial || 'permissions' in b) out.permissions = cleanPermissions(b.permissions);
  return out;
}
const ROLE_TAKEN = 'A role with this name already exists';

router.get('/roles', can('roles'), async (req, res) => {
  const db = scoped(req);
  const rows = await db.q(`${ROLE_SQL} ORDER BY r.locked DESC, r.builtin DESC, r.name`);
  const m = await permsFor(db, rows.map((r) => r.id));
  res.json({ items: rows.map((r) => ({ ...roleItem(r, m.get(r.id)), mine: r.id === req.user?.role_id })), total: rows.length, page: 1, page_size: rows.length });
});

router.get('/roles/:id', can('roles'), async (req, res) => {
  const item = await getRole(scoped(req), req.params.id);
  res.json({ item: { ...item, mine: item.id === req.user?.role_id } });
});

router.post('/roles', can('roles', 'create'), async (req, res) => {
  const db = scoped(req);
  const v = readRole(req.body);
  if (await db.one('SELECT id FROM role WHERE client_id = {{client}} AND name = ?', [v.name])) throw conflict(ROLE_TAKEN, 'name');
  await assertWithinMine(req, v.permissions, v.scope, { action: 'Created', module: 'roles', record: v.name });
  const id = await tx(async (t) => {
    const sdb = scoped(req, t);
    const r = await sdb.q("INSERT INTO role (client_id, name, description, builtin, locked, scope) VALUES ({{client}},?,?,0,0,?)", [v.name, v.description, v.scope])
      .catch((e) => dupGuard(e, ROLE_TAKEN, 'name'));
    // role_permission has no client_id: the role id was just created for this client inside the transaction.
    await savePermissions((sql, args) => t.q(sql, args), r.insertId, v.permissions);
    return r.insertId;
  });
  await clientAudit(req, {
    action: 'Created', module: 'roles', record: v.name, summary: `New role · ${SCOPE_LABEL[v.scope]}`,
    changes: permChanges({}, v.permissions),
  });
  res.status(201).json({ item: await getRole(db, id) });
});

router.patch('/roles/:id', can('roles', 'edit'), async (req, res) => {
  const db = scoped(req);
  const before = await getRole(db, req.params.id);
  if (before.locked) {
    await clientAudit(req, { action: 'Permissions changed', module: 'roles', record: before.name, summary: 'Tried to change the Client admin role. Blocked: it can’t be changed', result: 'blocked' });
    throw blocked('Client admin always has every permission. It can’t be reduced, renamed or deleted.');
  }
  const v = readRole(req.body, true);
  const nextPerms = v.permissions ?? before.permissions;
  const pc = permChanges(before.permissions, nextPerms);
  // Nobody can add access to their own role (including widening the data scope).
  if (req.user && req.user.role_id === before.id) {
    const added = pc.filter((c) => c[2] === 'Yes');
    const widened = v.scope === 'all' && before.scope === 'own';
    if (added.length || widened) {
      const what = [...added.map((c) => c[0]), ...(widened ? ['data scope: all'] : [])].join(', ');
      await clientAudit(req, {
        action: 'Permissions changed', module: 'roles', record: before.name,
        summary: `Tried to add ${what} to their own role. Blocked: nobody can add access to their own role`.slice(0, 500),
        changes: added.map((c) => [c[0], 'No', 'Yes (blocked)']), result: 'blocked',
      });
      throw blocked('You have this role yourself. Ask another admin to make this change, so nobody can give themselves more access.');
    }
  }
  // Nor can anyone (but a Client admin) add access to any role that they don't have themselves.
  {
    const added = {};
    for (const m of MODULES) for (const a of MODULE_ACTIONS[m]) if (nextPerms?.[m]?.includes(a) && !before.permissions?.[m]?.includes(a)) (added[m] ??= []).push(a);
    const widened = v.scope === 'all' && before.scope === 'own' ? 'all' : null;
    await assertWithinMine(req, added, widened, { action: 'Permissions changed', module: 'roles', record: before.name });
  }
  if (v.name && v.name !== before.name && (await db.one('SELECT id FROM role WHERE client_id = {{client}} AND name = ? AND id <> ?', [v.name, before.id]))) {
    throw conflict(ROLE_TAKEN, 'name');
  }
  await tx(async (t) => {
    const sdb = scoped(req, t);
    const f = ['name', 'description', 'scope'].filter((k) => k in v);
    if (f.length) {
      await sdb.q(`UPDATE role SET ${f.map((k) => `${k} = ?`).join(', ')} WHERE client_id = {{client}} AND id = ?`, [...f.map((k) => v[k]), before.id])
        .catch((e) => dupGuard(e, ROLE_TAKEN, 'name'));
    }
    if (v.permissions) await savePermissions((sql, args) => t.q(sql, args), before.id, v.permissions);
  });
  const changes = [
    ...diff(before, v, { name: 'Name', description: 'Description' }),
    ...diff({ scope: SCOPE_LABEL[before.scope] }, 'scope' in v ? { scope: SCOPE_LABEL[v.scope] } : {}, { scope: 'Data they see' }),
    ...pc,
  ];
  const item = await getRole(db, before.id);
  if (changes.length) {
    const added = pc.filter((c) => c[2] === 'Yes').map((c) => c[0]);
    const removed = pc.filter((c) => c[2] === 'No').map((c) => c[0]);
    const summary = [added.length && `Added ${added.join(', ')}`, removed.length && `Removed ${removed.join(', ')}`].filter(Boolean).join(' · ') || `Changed ${changes.map((c) => c[0].toLowerCase()).join(', ')}`;
    await clientAudit(req, { action: 'Permissions changed', module: 'roles', record: item.name, summary: summary.slice(0, 500), changes });
  }
  res.json({ item, affected_users: item.users_count });
});

router.delete('/roles/:id', can('roles', 'delete'), async (req, res) => {
  const db = scoped(req);
  const r = await getRole(db, req.params.id);
  if (r.locked) throw blocked('The Client admin role can’t be deleted.');
  if (r.builtin) throw conflict('Built-in roles can’t be deleted. Duplicate it to make your own.');
  if (r.users_count) throw conflict(`${plural(r.users_count, 'person has', 'people have')} this role. Give them another role first.`);
  await db.q('DELETE FROM role WHERE client_id = {{client}} AND id = ? AND builtin = 0', [r.id]).catch((e) => {
    if (e?.code === 'ER_ROW_IS_REFERENCED_2') throw conflict('People still have this role. Give them another role first.');
    throw e;
  });
  await clientAudit(req, { action: 'Deleted', module: 'roles', record: r.name, summary: 'Role deleted · nobody had it' });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- key batches

const KB_SQL = `SELECT k.id, k.code, k.label_type, k.capacity, k.used, k.status,
    CASE WHEN k.status = 'retired' THEN 'retired' WHEN k.status = 'full' OR k.used >= k.capacity THEN 'full'
         WHEN k.used > 0 THEN 'in_use' ELSE 'available' END AS state, k.created_at, k.created_by, u.name AS created_by_name, c.name AS client_name
  FROM key_batch k
  JOIN client c ON c.id = k.client_id
  LEFT JOIN user u ON u.id = k.created_by AND u.client_id = {{client}}
  WHERE k.client_id = {{client}}`;
// Never select wrapped_root_key into a response.
const kbItem = (r) => ({
  id: r.id, code: r.code, label_type: r.label_type, capacity: r.capacity, used: r.used, status: r.status, state: r.state,
  created_at: r.created_at, created_by_name: r.created_by_name ?? null, client_name: r.client_name,
});
const LABEL_TYPE = { ntag424_plain: 'NTAG 424 DNA · plain label', ntag424_tagtamper: 'NTAG 424 DNA TagTamper · seal loop' };

// People who can create batches need the key batch options for the New batch form (docs/01: Staff/Manager).
const canListKeyBatches = (req, res, next) =>
  (req.perms?.batches?.includes('create') && !req.perms?.key_batches?.includes('view') ? next() : can('key_batches')(req, res, next));
router.get('/key-batches', canListKeyBatches, async (req, res) => {
  const db = scoped(req);
  const w = where();
  const own = ownScope(req, 'y.created_by');
  const q = str(req.query.q, 20);
  if (q) w.add('y.code LIKE ?', like(q.toUpperCase()));
  if (LABEL_TYPE[req.query.label_type]) w.add('y.label_type = ?', req.query.label_type);
  // status: the page's states (available | in_use | full | retired) or the stored status (active).
  if (['available', 'in_use', 'full', 'retired'].includes(req.query.status)) w.add('y.state = ?', req.query.status);
  else if (req.query.status === 'active') w.add('y.status = ?', 'active');
  const p = listParams(req);
  if (p.from) w.add('y.created_at >= ?', p.from);
  if (p.to) w.add('y.created_at <= ?', p.to);
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${KB_SQL}) y WHERE 1=1${w.sql()}${own.sql}`, args: [...w.args, ...own.args],
    sortable: { code: 'x.code', created_at: 'x.created_at', used: 'x.used', label_type: 'x.label_type', status: 'x.state' }, defaultSort: 'created_at',
    map: kbItem,
    csv: {
      module: 'key_batches', file: 'key-batches', noun: 'key batch', nouns: 'key batches',
      columns: [['Code', (r) => r.code], ['Label type', (r) => LABEL_TYPE[r.label_type]], ['Tags used', (r) => r.used], ['Capacity', (r) => r.capacity],
        ['Status', (r) => ({ available: 'Available', in_use: 'In use', full: 'Full', retired: 'Retired' })[r.state] ?? r.status],
        ['Created', (r) => r.created_at], ['Created by', (r) => r.created_by_name]],
    },
  });
  sendList(res, out);
});

router.post('/key-batches', can('key_batches', 'create'), async (req, res) => {
  const db = scoped(req);
  const raw = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const labelType = req.body?.label_type;
  check([
    [raw, 'code', 'Enter a key batch code'],
    [/^[A-Z0-9]{2,12}$/.test(raw), 'code', 'Use 2–12 letters or digits, no spaces'],
    [LABEL_TYPE[labelType], 'label_type', 'Choose a label type'],
  ]);
  const TAKEN = 'Another key batch already uses this code';
  // Codes are globally unique (they go into every tag's link): the UNIQUE index decides, so no other
  // client's key batches are ever read here.
  const kms = await import('../lib/kms.js');
  const make = kms.createBatchRootKey ?? kms.createBatchKey;
  const wrapped = await make();
  const r = await db.q('INSERT INTO key_batch (client_id, code, label_type, capacity, wrapped_root_key, created_by) VALUES ({{client}},?,?,10000,?,?)',
    [raw, labelType, wrapped, meId(req)]).catch((e) => dupGuard(e, TAKEN, 'code'));
  const item = kbItem(await db.one(`${KB_SQL} AND k.id = ?`, [r.insertId]));
  await clientAudit(req, { action: 'Created', module: 'key_batches', record: item.code, summary: `${LABEL_TYPE[labelType]} · up to 10,000 tags · keys made on the server` });
  res.status(201).json({ item });
});

// ---------------------------------------------------------------- audit

const AUDIT_SQL = `SELECT id, at, actor_type, actor_id, actor_name, actor_role_label, action, module, record, summary, changes, result, ip, device
  FROM audit WHERE client_id = {{client}}`;
const auditItem = (r) => ({
  id: r.id, at: r.at, actor_type: r.actor_type, actor_name: r.actor_name ?? 'Unknown', actor_role_label: r.actor_role_label, action: r.action,
  module: r.module, record: r.record, summary: r.summary, changes: typeof r.changes === 'string' ? JSON.parse(r.changes) : r.changes ?? [],
  result: r.result, ip: r.ip, device: r.device,
});

router.get('/audit', can('audit'), async (req, res) => {
  const db = scoped(req);
  const w = where();
  if (qval(req, 'actor')) w.add('y.actor_name = ?', str(req.query.actor, 120));
  if (idOf(req.query.actor_id)) w.add("y.actor_type = 'user' AND y.actor_id = ?", idOf(req.query.actor_id));
  if (qval(req, 'module')) w.add('y.module = ?', str(req.query.module, 20));
  if (qval(req, 'action')) w.add('y.action = ?', str(req.query.action, 80));
  if (['done', 'blocked', 'failed'].includes(req.query.result)) w.add('y.result = ?', req.query.result);
  const q = str(req.query.q, 120);
  if (q) w.add('(y.record LIKE ? OR y.actor_name LIKE ? OR y.summary LIKE ?)', like(q), like(q), like(q));
  const p = listParams(req);
  if (p.from) w.add('y.at >= ?', p.from);
  if (p.to) w.add('y.at <= ?', p.to);
  const out = await runList(req, res, db, {
    sql: `SELECT y.* FROM (${AUDIT_SQL}) y WHERE 1=1${w.sql()}`, args: w.args,
    sortable: { at: 'x.at' }, defaultSort: 'at',
    map: auditItem,
    csv: {
      module: 'audit', file: 'audit-trail', noun: 'entry', nouns: 'entries',
      columns: [['When', (r) => r.at], ['Who', (r) => r.actor_name], ['Role', (r) => r.actor_role_label], ['Action', (r) => r.action], ['Area', (r) => r.module],
        ['Record', (r) => r.record], ['Change', (r) => r.summary], ['Result', (r) => r.result], ['IP', (r) => r.ip], ['Device', (r) => r.device]],
    },
  });
  if (out?.items) {
    const [actors, actions, modules] = await Promise.all([
      db.q('SELECT DISTINCT actor_name AS v FROM audit WHERE client_id = {{client}} AND actor_name IS NOT NULL ORDER BY v'),
      db.q('SELECT DISTINCT action AS v FROM audit WHERE client_id = {{client}} ORDER BY v'),
      db.q('SELECT DISTINCT module AS v FROM audit WHERE client_id = {{client}} ORDER BY v'),
    ]);
    out.filters = { actors: actors.map((r) => r.v), actions: actions.map((r) => r.v), modules: modules.map((r) => r.v) };
  }
  sendList(res, out);
});

router.get('/audit/:id', can('audit'), async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) throw notFound();
  const r = await scoped(req).one(`${AUDIT_SQL} AND id = ?`, [id]);
  if (!r) throw notFound();
  res.json({ item: auditItem(r) });
});

// ---------------------------------------------------------------- settings

const SETTINGS_DEFAULTS = { show_warranty_button: 1, show_tap_count: 1, alert_emails: [], alert_each_not_genuine: 1, daily_summary: 1, require_2fa_all: 0, session_hours: 8 };

async function readSettings(req) {
  const db = scoped(req);
  const c = await clientRow(req);
  const s = (await db.one('SELECT * FROM client_settings WHERE client_id = {{client}}')) ?? SETTINGS_DEFAULTS;
  const emails = typeof s.alert_emails === 'string' ? JSON.parse(s.alert_emails) : s.alert_emails;
  return {
    branding: { theme_color: c.theme_color, logo_url: logoUrl(c), support_email: process.env.SUPPORT_EMAIL || 'support@iinovontrutag.com' },
    support_whatsapp: c.support_whatsapp ?? null,
    show_warranty_button: bool(s.show_warranty_button), show_tap_count: bool(s.show_tap_count),
    alert_emails: Array.isArray(emails) ? emails : [], alert_each_not_genuine: bool(s.alert_each_not_genuine),
    daily_summary: bool(s.daily_summary), require_2fa_all: bool(s.require_2fa_all), session_hours: num(s.session_hours) || 8,
  };
}

router.get('/settings', can('settings'), async (req, res) => {
  res.json(await readSettings(req));
});

router.patch('/settings', can('settings', 'edit'), async (req, res) => {
  const db = scoped(req);
  const before = await readSettings(req);
  const b = req.body ?? {};
  const next = { ...before };
  for (const k of ['show_warranty_button', 'show_tap_count', 'alert_each_not_genuine', 'daily_summary', 'require_2fa_all']) {
    if (k in b) { check([[typeof b[k] === 'boolean', k, 'Choose on or off']]); next[k] = b[k]; }
  }
  if ('alert_emails' in b) {
    const list = Array.isArray(b.alert_emails) ? b.alert_emails : typeof b.alert_emails === 'string' ? b.alert_emails.split(/[,;\s]+/) : null;
    check([[list, 'alert_emails', 'Enter a valid email address']]);
    const emails = [...new Set(list.map((e) => normEmail(e)).filter(Boolean))];
    check([[emails.every(isEmail), 'alert_emails', 'Enter a valid email address'], [emails.length <= 10, 'alert_emails', 'Add up to 10 email addresses']]);
    next.alert_emails = emails;
  }
  if ('session_hours' in b) {
    check([[[1, 8, 24].includes(Number(b.session_hours)), 'session_hours', 'Choose 1, 8 or 24 hours']]);
    next.session_hours = Number(b.session_hours);
  }
  if ('support_whatsapp' in b) {
    const v = optStr(b.support_whatsapp, 40);
    check([[!v || /^\+?[0-9][0-9 -]{6,19}$/.test(v), 'support_whatsapp', 'Enter a mobile number like +92 3xx xxxxxxx']]);
    next.support_whatsapp = v;
  }
  // `branding` is read-only here (set by iinovon); it is ignored if a form sends it back.
  await db.q(
    `INSERT INTO client_settings (client_id, show_warranty_button, show_tap_count, alert_emails, alert_each_not_genuine, daily_summary, require_2fa_all, session_hours)
     VALUES ({{client}},?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE show_warranty_button = VALUES(show_warranty_button), show_tap_count = VALUES(show_tap_count), alert_emails = VALUES(alert_emails),
       alert_each_not_genuine = VALUES(alert_each_not_genuine), daily_summary = VALUES(daily_summary), require_2fa_all = VALUES(require_2fa_all),
       session_hours = VALUES(session_hours)`,
    [next.show_warranty_button ? 1 : 0, next.show_tap_count ? 1 : 0, JSON.stringify(next.alert_emails), next.alert_each_not_genuine ? 1 : 0,
      next.daily_summary ? 1 : 0, next.require_2fa_all ? 1 : 0, next.session_hours]);
  if (next.support_whatsapp !== before.support_whatsapp) {
    await db.q('UPDATE client SET support_whatsapp = ? WHERE id = {{client}}', [next.support_whatsapp]);
  }
  const yn = (v) => (typeof v === 'boolean' ? (v ? 'On' : 'Off') : Array.isArray(v) ? v.join(', ') || null : v);
  const labels = {
    show_warranty_button: 'Show Register warranty button', show_tap_count: 'Show the number of taps', support_whatsapp: 'WhatsApp number',
    alert_emails: 'Email alerts to', alert_each_not_genuine: 'Email for every Not genuine tap', daily_summary: 'Daily summary',
    require_2fa_all: 'Require two-factor for everyone', session_hours: 'Sign out after (hours)',
  };
  const map = (o) => Object.fromEntries(Object.keys(labels).map((k) => [k, yn(o[k])]));
  const changes = diff(map(before), map(next), labels);
  if (changes.length) {
    await clientAudit(req, { action: 'Settings changed', module: 'settings', record: req.clientName, summary: changes.map((c) => c[0]).join(', '), changes });
  }
  res.json(await readSettings(req));
});

// ---------------------------------------------------------------- data backup (only when iinovon allows it for this client)
const backupNotAllowed = () => new HttpError(403, 'no_access', 'Data backup isn’t turned on for this dashboard. Ask iinovon to allow it.');
// The backup holds every module's data (users and the audit trail too), so only a Client admin (or iinovon staff) can take it.
async function adminOnly(req, _res, next) {
  if (isAdminActor(req)) return next();
  await clientAudit(req, { action: 'Tried to export without access', module: 'settings', record: 'Data backup', summary: `${req.method} ${req.originalUrl}`.slice(0, 500), result: 'blocked' });
  throw new HttpError(403, 'no_access', 'Only a Client admin can download a data backup.');
}
async function backupAllowed(req) {
  return bool((await scoped(req).one('SELECT backup_allowed FROM client WHERE id = {{client}}'))?.backup_allowed);
}

router.get('/backup', can('settings', 'edit'), adminOnly, async (req, res) => {
  const allowed = await backupAllowed(req);
  const items = await scoped(req).q(
    `SELECT b.id, b.created_at, b.row_count, b.size_bytes, b.status, COALESCE(u.name, s.name) AS by_name, (s.id IS NOT NULL) AS by_iinovon
     FROM backup b LEFT JOIN user u ON u.id = b.created_by_user LEFT JOIN staff s ON s.id = b.created_by
     WHERE b.client_id = {{client}} AND b.kind = 'client_export' ORDER BY b.created_at DESC, b.id DESC LIMIT 50`);
  res.json({ allowed, items: items.map((r) => ({ ...r, by_iinovon: bool(r.by_iinovon) })) });
});

router.post('/backup/export', can('settings', 'edit'), adminOnly, async (req, res) => {
  if (!(await backupAllowed(req))) throw backupNotAllowed();
  const { buf, rows } = await clientExport(req.clientId);
  const now = new Date();
  const file = `${req.clientName.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client'}-data-${now.toISOString().slice(0, 10)}.zip`;
  await scoped(req).q(
    `INSERT INTO backup (kind, status, client_id, file_name, size_bytes, row_count, created_at, finished_at, created_by, created_by_user)
     VALUES ('client_export', 'done', {{client}}, ?, ?, ?, ?, ?, ?, ?)`,
    [file, buf.length, rows, now, now, req.staff?.id ?? null, req.user?.id ?? null]);
  await clientAudit(req, { action: 'Exported', module: 'settings', record: 'Data backup', summary: `${rows} rows · ${file}` });
  if (!req.staff) {
    // Let iinovon see client downloads in the console audit too (staff sessions are mirrored by clientAudit already).
    await consoleAudit(null, {
      staff: null, action: 'Client downloaded a data backup', area: 'backups',
      detail: `${req.clientName} · ${req.actor.name} · ${rows} rows`, target_type: 'client', target_id: req.clientId,
    });
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
  res.send(buf);
});

export default router;
