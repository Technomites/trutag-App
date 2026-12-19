// Super Admin console API (/console/api). Staff with role super_admin only (requireStaff),
// except the password-reset link endpoints which are mounted before the guard.
// NOTE: dates are always passed in from JS (UTC) instead of NOW(3) so they match what mysql2 writes.
import express, { Router } from 'express';
import { q, one, tx } from '../db.js';
import {
  HttpError, bad, check, conflict, notFound, str, isEmail, normEmail, listParams, sendCsv, clientInfo, cookies, cookieOpts, COOKIE,
} from '../lib/http.js';
import {
  hashPassword, verifyPassword, passwordOk, passwordProblem, usedBefore, nextHistory, randomToken, sha256, stationToken, encryptSecret, decryptSecret,
} from '../lib/security.js';
import { createSession, endSessions, deleteSessionByToken } from '../lib/sessions.js';
import { requireStaff } from '../lib/guards.js';
import { consoleAudit, clientAudit } from '../lib/audit.js';
import { sendMail, sendTestMail, mailConfig, webUrl, fmtPk } from '../lib/mail.js';
import { createBuiltinRoles } from '../lib/permissions.js';
import { authLimiter, MSG } from '../lib/authflow.js';
import {
  createBackup, backupItem, backupFile, deleteBackupFile, saveUploadedBackup, restoreBackup, BackupFileError, BACKUP_COLS, checkCopyDir, CopyDirError,
  scheduleSettings, nextSlot,
} from '../lib/backup.js';

const router = Router();

// ---------------------------------------------------------------- copy
const M = {
  currentPw: 'That isn’t your current password',
  brandName: 'Enter the brand name',
  clientCode: 'Enter a client code',
  codeShape: 'Use 2–4 letters',
  codeTaken: 'Another client already uses this code',
  codeLocked: 'This client has encoded tags, so its code can’t change',
  fullName: 'Enter their full name',
  yourName: 'Enter your full name',
  email: 'Enter their email',
  validEmail: 'Enter a valid email address',
  teamEmailTaken: 'Someone on the team already uses this email',
  tempPw: 'Use 12+ characters with upper and lower case, a number and a symbol',
  userExists: 'This email already has an account. Open it from the Users list instead',
  stationName: 'Name the station',
  stationWhere: 'Say where the station is',
  stationRevoked: 'Revoked stations can’t change. Add the PC again as a new station.',
  stationInUse: 'This station has encoding history, so it stays in the records. Revoke it instead.',
  colour: 'Enter a colour like #66B846',
  website: 'Enter a web address like https://brand.com',
  logo: 'Use a PNG, JPG or SVG file up to 512 KB',
  logoUnsafe: 'This SVG has scripts or links in it. Save it as a plain SVG or use a PNG.',
  confirmName: 'Type the brand name to confirm',
  hasTags: 'This client has encoded tags, so it can’t be deleted.',
  role: 'Choose a role',
  linkGone: 'This link has expired or was already used. Ask another Super Admin to send a new one.',
  industry: 'Choose an industry from the list',
  industryName: 'Name the industry',
  industryTaken: 'An industry with this name already exists',
  industryInUse: 'Clients still belong to this industry. Move them to another industry first.',
};
const DAY = 86_400_000;
const ROLE_LABEL = { super_admin: 'Super Admin', operator: 'Operator' };
const AREAS = ['sign-in', 'clients', 'industries', 'team', 'stations', 'settings', 'backups', 'profile'];

const gone = () => new HttpError(410, 'gone', M.linkGone);
const forbid = (message) => new HttpError(403, 'no_access', message);
const idParam = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
};
const has = (body, k) => body && Object.hasOwn(body, k);
const staffActor = (req) => ({ type: 'staff', id: req.staff.id, name: req.staff.name, role_label: 'iinovon Super Admin' });
/** Client audit for console actions. req is not passed so the lib does not mirror it back into the console audit
 *  (we already write our own console row). */
const cAudit = (req, client_id, fields) => clientAudit(null, { client_id, actor: staffActor(req), ...fields });
/** Start of today in Pakistan (UTC+5) as a UTC Date. */
const pkDayStart = () => {
  const now = Date.now() + 5 * 3600_000;
  return new Date(now - (now % DAY) - 5 * 3600_000);
};
const ago = (days) => new Date(Date.now() - days * DAY);

function emailRules(email, field) {
  check([[email, field, M.email], [isEmail(email), field, M.validEmail]]);
}

// ---------------------------------------------------------------- logo validation
const LOGO_MAX = 512 * 1024;

function stripPng(buf) {
  const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(SIG)) return null;
  const DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  const parts = [SIG];
  let i = 8, sawEnd = false;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    const end = i + 12 + len;
    if (end > buf.length) return null;
    if (!DROP.has(type)) parts.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') { sawEnd = true; break; }
  }
  return sawEnd ? Buffer.concat(parts) : null;
}

function stripJpeg(buf) {
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) return null;
  const parts = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1];
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { parts.push(buf.subarray(i, i + 2)); i += 2; continue; }
    if (m === 0xff) { i += 1; continue; }
    if (m === 0xda || m === 0xd9) { parts.push(buf.subarray(i)); return Buffer.concat(parts); } // start of scan: rest is image data
    const len = buf.readUInt16BE(i + 2);
    const end = i + 2 + len;
    if (len < 2 || end > buf.length) return null;
    // Drop EXIF/XMP (APP1), Photoshop/IPTC (APP13) and comments.
    if (!(m === 0xe1 || m === 0xed || m === 0xfe)) parts.push(buf.subarray(i, end));
    i = end;
  }
  return null;
}

function cleanSvg(buf) {
  let s = buf.toString('utf8').replace(/^﻿/, '');
  if (!/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>[]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(s)) return null;
  const unsafe = [
    /<script/i, /\son[a-z]+\s*=/i, /javascript:/i, /<!ENTITY/i, /<foreignObject/i, /<(iframe|embed|object|audio|video|image)\b[^>]*\bhref/i,
    /(?:xlink:)?href\s*=\s*["']?\s*(?!#)[^\s"'>]/i, /url\(\s*["']?\s*(?!#)/i, /@import/i, /data:text\/html/i,
    // SMIL can set href / event attributes at runtime; entity-encoded "javascript:" hides from the check above.
    /<(?:set|animate|animateMotion|animateTransform)\b[^>]*\battributeName\s*=\s*["']?\s*(?:on|(?:xlink:)?href)/i,
    /<handler\b/i, /&#(?:x0*[46]a|0*(?:74|106));?/i,
  ];
  if (unsafe.some((re) => re.test(s))) return 'unsafe';
  s = s.replace(/<metadata[\s\S]*?<\/metadata>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  return Buffer.from(s, 'utf8');
}

/** Parse and sanitise a data URL. Returns { mime, data } or throws a field error. */
export function parseLogo(dataUrl, field = 'logo_data_url') {
  if (typeof dataUrl !== 'string') throw bad(field, M.logo);
  const m = /^data:(image\/(?:png|jpeg|jpg|svg\+xml));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!m) throw bad(field, M.logo);
  const declared = m[1].toLowerCase().replace('image/jpg', 'image/jpeg');
  const raw = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!raw.length || raw.length > LOGO_MAX) throw bad(field, M.logo);
  let data = null, mime = null;
  if (raw[0] === 0x89) { data = stripPng(raw); mime = 'image/png'; }
  else if (raw[0] === 0xff) { data = stripJpeg(raw); mime = 'image/jpeg'; }
  else {
    data = cleanSvg(raw); mime = 'image/svg+xml';
    if (data === 'unsafe') throw bad(field, M.logoUnsafe);
  }
  if (!data || mime !== declared) throw bad(field, M.logo);
  return { mime, data };
}

function cleanColour(v, field = 'theme_color') {
  const c = str(v, 7);
  check([[/^#[0-9a-fA-F]{6}$/.test(c), field, M.colour]]);
  return c.toUpperCase();
}
function cleanWebsite(v) {
  let w = str(v, 255);
  if (!w) return null;
  if (!/^https?:\/\//i.test(w)) w = `https://${w}`;
  try {
    const u = new URL(w);
    if (!/\./.test(u.hostname)) throw new Error('host');
    return u.toString().replace(/\/$/, '');
  } catch {
    throw bad('website', M.website);
  }
}
function cleanCode(v) {
  const code = str(v, 10).toUpperCase();
  check([[code, 'code', M.clientCode], [/^[A-Z]{2,4}$/.test(code), 'code', M.codeShape]]);
  return code;
}

// ================================================================ password reset links (no session)
async function loadReset(token) {
  if (typeof token !== 'string' || !token || token.length > 100) return null;
  const r = await one(
    `SELECT pr.id, pr.staff_id, pr.expires_at, pr.used_at, s.name, s.email, s.status, s.password_hash, s.password_history
     FROM password_reset pr JOIN staff s ON s.id = pr.staff_id WHERE pr.token_hash = ? AND pr.realm = 'console'`, [sha256(token)]);
  if (!r || r.used_at || new Date(r.expires_at) <= new Date() || r.status !== 'active') return null;
  return r;
}

router.get('/reset/:token', authLimiter, async (req, res) => {
  const r = await loadReset(req.params.token);
  if (!r) throw gone();
  res.json({ ok: true, name: r.name, email: r.email });
});

router.post('/reset', authLimiter, async (req, res) => {
  const pw = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
  const r = await loadReset(req.body?.token);
  if (!r) throw gone();
  check([[passwordOk(pw), 'new_password', passwordProblem(pw)]]);
  if (await usedBefore(pw, r.password_hash, r.password_history)) throw bad('new_password', MSG.reused);
  const hash = await hashPassword(pw);
  const now = new Date();
  await tx(async (t) => {
    const used = await t.q('UPDATE password_reset SET used_at = ? WHERE id = ? AND used_at IS NULL', [now, r.id]);
    if (used.affectedRows !== 1) throw gone();
    await t.q("UPDATE password_reset SET used_at = ? WHERE staff_id = ? AND realm = 'console' AND used_at IS NULL", [now, r.staff_id]);
    await t.q(
      'UPDATE staff SET password_hash = ?, password_history = ?, must_change_password = 0, failed_logins = 0, locked_until = NULL WHERE id = ?',
      [hash, JSON.stringify(nextHistory(r.password_hash, r.password_history)), r.staff_id]);
    await t.q('DELETE FROM session WHERE staff_id = ?', [r.staff_id]);
    await t.q("DELETE FROM auth_pending WHERE staff_id = ? AND realm = 'console'", [r.staff_id]);
  });
  await consoleAudit(req, {
    staff: { id: r.staff_id, name: r.name }, action: 'Password changed', area: 'profile',
    detail: r.password_hash ? 'Set with a reset link. Other devices signed out.' : 'First password set with the setup link',
    target_type: 'staff', target_id: r.staff_id,
  });
  await sendMail('changed', r.email, { name: r.name, when: fmtPk(now), device: clientInfo(req).device });
  res.json({ ok: true });
});

// ================================================================ everything below needs a Super Admin session
router.use(requireStaff);

// ---------------------------------------------------------------- me
router.get('/me', async (req, res) => {
  const s = await one('SELECT id, name, email, role, status, last_sign_in_at, totp_secret_enc IS NOT NULL AS two_factor FROM staff WHERE id = ?', [req.staff.id]);
  const [{ n }] = await q("SELECT COUNT(*) AS n FROM session WHERE staff_id = ? AND realm = 'console' AND id <> ? AND expires_at > ?", [req.staff.id, req.session.id, new Date()]);
  res.json({ ...s, two_factor: !!s.two_factor, other_sessions: n });
});

/** Password history and recent sign-ins for the signed-in staff member (My profile). */
const PASSWORD_ACTIONS = ['Password changed', 'Teammate added', 'Teammate reset from command line', 'Password reset sent', 'Temporary password set', 'Two-factor reset'];
router.get('/me/security', async (req, res) => {
  const id = req.staff.id;
  const events = await q(
    `SELECT a.id, a.at, a.action, a.detail, a.staff_id, a.staff_name AS by_name, a.ip, a.device FROM console_audit a
     WHERE a.target_type = 'staff' AND a.target_id = ? AND a.action IN (?) ORDER BY a.at DESC, a.id DESC LIMIT 50`,
    [String(id), PASSWORD_ACTIONS]);
  const sign_ins = await q(
    `SELECT id, at, result, ip, device FROM sign_in_event WHERE realm = 'console' AND staff_id = ? ORDER BY at DESC, id DESC LIMIT 20`, [id]);
  const lastChange = events.find((e) => e.action === 'Password changed');
  const created = await one('SELECT created_at FROM staff WHERE id = ?', [id]);
  res.json({
    password_changed_at: lastChange?.at ?? null,
    account_created_at: created?.created_at ?? null,
    password_events: events.map((e) => ({ ...e, by_name: e.staff_id === id ? 'You' : e.by_name ?? 'System' })),
    sign_ins,
  });
});

router.patch('/me', async (req, res) => {
  const name = str(req.body?.name, 120);
  check([[name, 'name', M.yourName]]);
  if (name !== req.staff.name) {
    await q('UPDATE staff SET name = ? WHERE id = ?', [name, req.staff.id]);
    await consoleAudit(req, { staff: { id: req.staff.id, name }, action: 'Profile changed', area: 'profile', detail: `Name: ${req.staff.name} → ${name}`, target_type: 'staff', target_id: req.staff.id });
  }
  res.json({ item: await one('SELECT id, name, email, role, status, last_sign_in_at FROM staff WHERE id = ?', [req.staff.id]) });
});

router.post('/me/password', async (req, res) => {
  const cur = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
  const pw = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
  check([[cur, 'current_password', M.currentPw]]);
  if (!(await verifyPassword(cur, req.staff.password_hash))) throw bad('current_password', M.currentPw);
  check([[passwordOk(pw), 'new_password', passwordProblem(pw)]]);
  if (await usedBefore(pw, req.staff.password_hash, req.staff.password_history)) throw bad('new_password', MSG.reused);
  await q('UPDATE staff SET password_hash = ?, password_history = ?, must_change_password = 0 WHERE id = ?',
    [await hashPassword(pw), JSON.stringify(nextHistory(req.staff.password_hash, req.staff.password_history)), req.staff.id]);
  await endSessions({ staff_id: req.staff.id, exceptId: req.session.id });
  await consoleAudit(req, { action: 'Password changed', area: 'profile', detail: 'Changed on My profile. Other devices signed out.', target_type: 'staff', target_id: req.staff.id });
  await sendMail('changed', req.staff.email, { name: req.staff.name, when: fmtPk(new Date()), device: clientInfo(req).device });
  res.json({ ok: true });
});

router.post('/me/sign-out-others', async (req, res) => {
  await endSessions({ staff_id: req.staff.id, exceptId: req.session.id });
  await consoleAudit(req, { action: 'Signed out other devices', area: 'profile', detail: 'From My profile', target_type: 'staff', target_id: req.staff.id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- overview
const OVERVIEW_CLIENT_COLS = `c.id, c.name, c.code, c.status, c.theme_color,
  (SELECT COUNT(*) FROM tag t WHERE t.client_id = c.id) AS tags,
  (SELECT COUNT(*) FROM scan s WHERE s.client_id = c.id AND s.at >= ?) AS taps_7d,
  (SELECT COUNT(*) FROM scan s WHERE s.client_id = c.id AND s.at >= ? AND s.result = 'not_genuine') AS not_genuine_7d,
  (SELECT COUNT(*) FROM alert a WHERE a.client_id = c.id AND a.status = 'open') AS open_alerts,
  (SELECT MAX(s.at) FROM scan s WHERE s.client_id = c.id) AS last_tap_at,
  (SELECT u.name FROM user u JOIN role r ON r.id = u.role_id AND r.locked = 1
     WHERE u.client_id = c.id ORDER BY (u.status = 'active') DESC, u.id LIMIT 1) AS admin_name,
  (SELECT u.status FROM user u JOIN role r ON r.id = u.role_id AND r.locked = 1
     WHERE u.client_id = c.id ORDER BY (u.status = 'active') DESC, u.id LIMIT 1) AS admin_status`;

router.get('/overview', async (_req, res) => {
  const d7 = ago(7), today = pkDayStart();
  const [k] = await q(
    `SELECT (SELECT COUNT(*) FROM client) AS clients,
            (SELECT COUNT(*) FROM tag) AS tags,
            (SELECT COUNT(*) FROM scan) AS taps,
            (SELECT COUNT(*) FROM alert WHERE status = 'open') AS open_alerts`);
  const clients = await q(`SELECT ${OVERVIEW_CLIENT_COLS} FROM client c ORDER BY c.name`, [d7, d7]);
  const [e] = await q(
    `SELECT (SELECT COUNT(*) FROM tag WHERE encoded_at >= ?) AS tags_today,
            (SELECT COUNT(*) FROM tag WHERE encoded_at >= ?) AS tags_7d,
            (SELECT COUNT(*) FROM encode_event WHERE outcome = 'set_aside' AND at >= ?) AS set_aside_7d,
            (SELECT COUNT(*) FROM station WHERE status = 'active') AS stations_active`, [today, d7, d7]);
  const last = await one('SELECT serial, encoded_at AS at FROM tag ORDER BY encoded_at DESC, id DESC LIMIT 1');
  const stations = await q("SELECT id, name, last_seen_at FROM station WHERE status = 'active' ORDER BY name");
  res.json({ kpis: k, clients, encoding: { ...e, last_encoded: last, stations } });
});

/** Client health table on the Overview, as a filterable/sortable list (same rows as overview.clients). */
router.get('/overview/clients', async (req, res) => {
  const d7 = ago(7);
  const p = listParams(req, {
    name: 'x.name', code: 'x.code', status: 'x.status', tags: 'x.tags', taps_7d: 'x.taps_7d', not_genuine_7d: 'x.not_genuine_7d',
    open_alerts: 'x.open_alerts', last_tap_at: 'x.last_tap_at', admin: 'x.admin_name',
  }, 'name');
  const where = ['1=1'], args = [];
  if (['active', 'paused'].includes(req.query.status)) { where.push('x.status = ?'); args.push(req.query.status); }
  if (p.q) { where.push('(x.name LIKE ? OR x.code LIKE ? OR x.admin_name LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`, `%${p.q}%`); }
  for (const [col, n] of minFilters(req, { tags_min: 'x.tags', taps_min: 'x.taps_7d', open_alerts_min: 'x.open_alerts' })) {
    where.push(`${col} >= ?`); args.push(n);
  }
  const from = `(SELECT ${OVERVIEW_CLIENT_COLS} FROM client c) x WHERE ${where.join(' AND ')}`;
  const all = [d7, d7, ...args];
  const orderBy = req.query.sort ? p.orderBy : 'x.name ASC';
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM ${from}`, all);
  const items = await q(`SELECT x.* FROM ${from} ORDER BY ${orderBy}, x.id LIMIT ? OFFSET ?`, [...all, p.page_size, p.offset]);
  res.json({ items, total, page: p.page, page_size: p.page_size });
});

// ---------------------------------------------------------------- clients
const logoUrl = (c) => (c.has_logo ? `/console/api/clients/${c.id}/logo?v=${new Date(c.logo_updated_at || 0).getTime()}` : null);
const CLIENT_COLS = `c.id, c.name, c.code, c.website, c.industry_id, c.backup_allowed, (SELECT i.name FROM industry i WHERE i.id = c.industry_id) AS industry_name, c.status, c.theme_color, c.logo_mime, c.logo_updated_at, c.logo_data IS NOT NULL AS has_logo, c.created_at,
  (SELECT COUNT(*) FROM product p WHERE p.client_id = c.id) AS products,
  (SELECT COUNT(*) FROM batch b WHERE b.client_id = c.id) AS batches,
  (SELECT COUNT(*) FROM tag t WHERE t.client_id = c.id) AS tags,
  (SELECT COUNT(*) FROM scan s WHERE s.client_id = c.id) AS taps,
  (SELECT COUNT(*) FROM user u WHERE u.client_id = c.id AND u.status <> 'deactivated') AS users,
  (SELECT COUNT(*) FROM alert a WHERE a.client_id = c.id AND a.status = 'open') AS open_alerts`;
const shapeClient = (c) => {
  const { has_logo, logo_mime, logo_updated_at, ...rest } = c;
  return { ...rest, backup_allowed: !!c.backup_allowed, logo_url: logoUrl(c), logo_mime: has_logo ? logo_mime : null };
};
async function clientItem(id) {
  const c = await one(`SELECT ${CLIENT_COLS} FROM client c WHERE c.id = ?`, [id]);
  if (!c) throw notFound();
  return shapeClient(c);
}

/** industry_id from a request body: null/'' clears it; otherwise it must name an existing industry. Returns { id, name }. */
async function cleanIndustry(v) {
  if (v === null || v === undefined || v === '') return { id: null, name: null };
  const n = Number(v);
  const row = Number.isInteger(n) && n > 0 ? await one('SELECT id, name FROM industry WHERE id = ?', [n]) : null;
  if (!row) throw bad('industry_id', M.industry);
  return row;
}

/** "At least" list filters: `?tags_min=10` → { col: 'x.tags', min: 10 }. Only whole numbers count. */
function minFilters(req, cols) {
  const out = [];
  for (const [param, col] of Object.entries(cols)) {
    const v = String(req.query[param] ?? '');
    if (/^\d{1,9}$/.test(v)) out.push([col, Number(v)]);
  }
  return out;
}

router.get('/clients', async (req, res) => {
  const p = listParams(req, {
    name: 'x.name', code: 'x.code', industry: 'x.industry_name', created_at: 'x.created_at', status: 'x.status', products: 'x.products', batches: 'x.batches',
    tags: 'x.tags', taps: 'x.taps', users: 'x.users', open_alerts: 'x.open_alerts',
  }, 'name');
  const where = ['1=1'], args = [];
  if (p.q) { where.push('(c.name LIKE ? OR c.code LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`); }
  if (['active', 'paused'].includes(req.query.status)) { where.push('c.status = ?'); args.push(req.query.status); }
  if (/^\d{1,9}$/.test(String(req.query.industry_id ?? ''))) { where.push('c.industry_id = ?'); args.push(Number(req.query.industry_id)); }
  const mins = minFilters(req, { tags_min: 'x.tags', taps_min: 'x.taps', users_min: 'x.users', open_alerts_min: 'x.open_alerts' });
  const outer = ['1=1', ...mins.map(([col]) => `${col} >= ?`)];
  const all = [...args, ...mins.map(([, n]) => n)];
  const from = `(SELECT ${CLIENT_COLS} FROM client c WHERE ${where.join(' AND ')}) x WHERE ${outer.join(' AND ')}`;
  const orderBy = req.query.sort ? p.orderBy : 'x.name ASC';
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM ${from}`, all);
  const rows = await q(`SELECT x.* FROM ${from} ORDER BY ${orderBy}, x.id LIMIT ? OFFSET ?`, [...all, p.page_size, p.offset]);
  res.json({ items: rows.map(shapeClient), total, page: p.page, page_size: p.page_size });
});

router.post('/clients', async (req, res) => {
  const b = req.body ?? {};
  const name = str(b.name, 120);
  check([[name, 'name', M.brandName]]);
  const code = cleanCode(b.code);
  const website = cleanWebsite(b.website);
  const industry = await cleanIndustry(b.industry_id);
  const theme_color = b.theme_color ? cleanColour(b.theme_color) : '#66B846';
  const logo = b.logo_data_url ? parseLogo(b.logo_data_url) : null;
  const adminName = str(b.admin?.name, 120);
  const adminEmail = normEmail(b.admin?.email);
  const adminPassword = typeof b.admin?.password === 'string' ? b.admin.password : '';
  check([[adminName, 'admin.name', M.fullName]]);
  emailRules(adminEmail, 'admin.email');
  check([[passwordOk(adminPassword), 'admin.password', passwordProblem(adminPassword)]]);
  if (await one('SELECT id FROM client WHERE code = ?', [code])) throw conflict(M.codeTaken, 'code');

  // The first Client admin gets a password set here (no invitation email). Share it with them.
  const adminHash = await hashPassword(adminPassword);
  const now = new Date();
  let clientId, adminId;
  try {
    await tx(async (t) => {
      const r = await t.q(
        `INSERT INTO client (name, code, website, industry_id, status, theme_color, logo_mime, logo_data, logo_updated_at, created_at, created_by)
         VALUES (?,?,?,?,'active',?,?,?,?,?,?)`,
        [name, code, website, industry.id, theme_color, logo?.mime ?? null, logo?.data ?? null, logo ? now : null, now, req.staff.id]);
      clientId = r.insertId;
      await t.q('INSERT INTO client_settings (client_id, alert_emails) VALUES (?, ?)', [clientId, JSON.stringify([adminEmail])]);
      const roles = await createBuiltinRoles(t.q, clientId);
      const u = await t.q(
        `INSERT INTO user (client_id, name, email, role_id, status, password_hash, invited_by_staff, created_at)
         VALUES (?,?,?,?,'active',?,?,?)`,
        [clientId, adminName, adminEmail, roles['Client admin'], adminHash, req.staff.id, now]);
      adminId = u.insertId;
    });
  } catch (e) {
    if (e?.code === 'ER_DUP_ENTRY') throw conflict(M.codeTaken, 'code');
    throw e;
  }
  await consoleAudit(req, { action: 'Client onboarded', area: 'clients', detail: `${name} (${code})${industry.name ? ` · ${industry.name}` : ''}${logo ? ' · logo added' : ''} · colour ${theme_color}`, target_type: 'client', target_id: clientId });
  await consoleAudit(req, { action: 'Client admin added', area: 'clients', detail: `${adminName} <${adminEmail}> · ${name} · password set by iinovon`, target_type: 'user', target_id: adminId });
  await cAudit(req, clientId, { action: 'Client onboarded', module: 'settings', record: name, summary: `Set up by iinovon (${code})` });
  await cAudit(req, clientId, { action: 'User created', module: 'users', record: adminEmail, summary: `${adminName} added as Client admin · password set by iinovon` });
  res.status(201).json({ item: await clientItem(clientId) });
});

async function adminsOf(clientId) {
  return q(
    `SELECT u.id, u.name, u.email, u.status, u.invited_at, u.invite_expires_at, u.last_sign_in_at
     FROM user u JOIN role r ON r.id = u.role_id WHERE u.client_id = ? AND r.locked = 1 ORDER BY u.name`, [clientId]);
}

router.get('/clients/:id', async (req, res) => {
  const item = await clientItem(idParam(req.params.id));
  const { products, batches, tags, taps, users } = item;
  res.json({ item, counts: { products, batches, tags, taps, users }, admins: await adminsOf(item.id) });
});

router.get('/clients/:id/logo', async (req, res) => {
  const c = await one('SELECT logo_mime, logo_data FROM client WHERE id = ?', [idParam(req.params.id)]);
  if (!c?.logo_data) throw notFound();
  res.setHeader('Content-Type', c.logo_mime);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.send(c.logo_data);
});

router.patch('/clients/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const before = await one(`SELECT c.id, c.name, c.code, c.website, c.status, c.industry_id, c.backup_allowed,
    (SELECT i.name FROM industry i WHERE i.id = c.industry_id) AS industry_name FROM client c WHERE c.id = ?`, [id]);
  if (!before) throw notFound();
  const b = req.body ?? {}, after = {};
  if (has(b, 'name')) { after.name = str(b.name, 120); check([[after.name, 'name', M.brandName]]); }
  if (has(b, 'code')) after.code = cleanCode(b.code);
  if (has(b, 'website')) after.website = cleanWebsite(b.website);
  if (has(b, 'status')) { check([[['active', 'paused'].includes(b.status), 'status', 'Choose Active or Paused']]); after.status = b.status; }
  if (has(b, 'backup_allowed')) after.backup_allowed = b.backup_allowed ? 1 : 0;
  let industryName = before.industry_name;
  if (has(b, 'industry_id')) { const ind = await cleanIndustry(b.industry_id); after.industry_id = ind.id; industryName = ind.name; }
  if (after.code && after.code !== before.code) {
    // Serials (CODE-000001) are written into encoded tags, so the code is frozen once tags exist.
    const [{ n }] = await q('SELECT COUNT(*) AS n FROM tag WHERE client_id = ?', [id]);
    if (n > 0) throw conflict(M.codeLocked, 'code');
    if (await one('SELECT id FROM client WHERE code = ? AND id <> ?', [after.code, id])) throw conflict(M.codeTaken, 'code');
  }
  const labels = { name: 'Name', code: 'Code', website: 'Website', status: 'Status', industry_id: 'Industry', backup_allowed: 'Data backup' };
  // Industry is stored as an id but logged by name; the backup switch as Allowed / Not allowed.
  const shown = (k, side) => {
    const v = side === 'before' ? before[k] : after[k];
    if (k === 'industry_id') return (side === 'before' ? before.industry_name : industryName) ?? null;
    if (k === 'backup_allowed') return v ? 'Allowed' : 'Not allowed';
    return v ?? null;
  };
  const changes = Object.keys(after).filter((k) => (before[k] ?? null) !== (after[k] ?? null)).map((k) => [labels[k], shown(k, 'before'), shown(k, 'after')]);
  if (changes.length) {
    const keys = changes.map(([l]) => Object.keys(labels).find((k) => labels[k] === l));
    try {
      await q(`UPDATE client SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => after[k]), id]);
    } catch (e) {
      if (e?.code === 'ER_DUP_ENTRY') throw conflict(M.codeTaken, 'code');
      throw e;
    }
    const detail = changes.map(([l, o, n]) => `${l}: ${o ?? '—'} → ${n ?? '—'}`).join('; ');
    await consoleAudit(req, { action: 'Client edited', area: 'clients', detail: `${before.name} · ${detail}`.slice(0, 500), target_type: 'client', target_id: id });
    await cAudit(req, id, { action: 'Client details changed', module: 'settings', record: after.name ?? before.name, summary: detail.slice(0, 500), changes });
  }
  res.json({ item: await clientItem(id) });
});

router.delete('/clients/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const c = await one('SELECT id, name, code FROM client WHERE id = ?', [id]);
  if (!c) throw notFound();
  check([[str(req.body?.confirm_name, 120) === c.name, 'confirm_name', M.confirmName]]);
  await tx(async (t) => {
    // Lock the client row, then re-check for tags inside the transaction.
    await t.q('SELECT id FROM client WHERE id = ? FOR UPDATE', [id]);
    const tags = await t.one('SELECT COUNT(*) AS n FROM tag WHERE client_id = ?', [id]);
    if (tags.n > 0) throw conflict(M.hasTags);
    const users = 'SELECT id FROM user WHERE client_id = ?';
    await t.q('DELETE FROM session WHERE client_id = ?', [id]);
    await t.q(`DELETE FROM session WHERE user_id IN (${users})`, [id]);
    await t.q(`DELETE FROM auth_pending WHERE realm = 'client' AND user_id IN (${users})`, [id]);
    await t.q(`DELETE FROM password_reset WHERE realm = 'client' AND user_id IN (${users})`, [id]);
    await t.q(`DELETE FROM sign_in_event WHERE realm = 'client' AND user_id IN (${users})`, [id]);
    await t.q('DELETE FROM alert WHERE client_id = ?', [id]);
    await t.q('DELETE FROM form_token WHERE client_id = ?', [id]);
    await t.q('DELETE FROM report WHERE client_id = ?', [id]);
    await t.q('DELETE FROM warranty WHERE client_id = ?', [id]);
    await t.q('DELETE FROM scan WHERE client_id = ?', [id]);
    await t.q('DELETE FROM key_request WHERE client_id = ?', [id]);
    await t.q('DELETE FROM encode_event WHERE run_id IN (SELECT id FROM encode_run WHERE client_id = ?)', [id]);
    await t.q('DELETE FROM encode_run WHERE client_id = ?', [id]);
    await t.q('DELETE FROM batch WHERE client_id = ?', [id]);
    await t.q('DELETE FROM key_batch WHERE client_id = ?', [id]);
    await t.q('DELETE FROM product WHERE client_id = ?', [id]); // product_detail cascades
    await t.q('DELETE FROM product_category WHERE client_id = ?', [id]);
    await t.q('DELETE FROM user WHERE client_id = ?', [id]);
    await t.q('DELETE FROM role WHERE client_id = ?', [id]); // role_permission cascades
    await t.q('DELETE FROM client WHERE id = ?', [id]); // client_settings cascades; audit rows are kept
  });
  await consoleAudit(req, { action: 'Client deleted', area: 'clients', detail: `${c.name} (${c.code})`, target_type: 'client', target_id: id });
  res.json({ ok: true });
});

router.put('/clients/:id/theme', async (req, res) => {
  const id = idParam(req.params.id);
  const c = await one('SELECT id, name, theme_color, logo_data IS NOT NULL AS has_logo FROM client WHERE id = ?', [id]);
  if (!c) throw notFound();
  const b = req.body ?? {};
  const colour = cleanColour(b.theme_color);
  let logoChanged = false;
  const sets = ['theme_color = ?'], args = [colour];
  if (has(b, 'logo_data_url')) {
    if (b.logo_data_url === null || b.logo_data_url === '') {
      if (c.has_logo) { sets.push('logo_mime = NULL, logo_data = NULL, logo_updated_at = ?'); args.push(new Date()); logoChanged = true; }
    } else {
      const logo = parseLogo(b.logo_data_url);
      sets.push('logo_mime = ?, logo_data = ?, logo_updated_at = ?'); args.push(logo.mime, logo.data, new Date());
      logoChanged = true;
    }
  }
  const colourChanged = colour !== c.theme_color;
  if (colourChanged || logoChanged) {
    await q(`UPDATE client SET ${sets.join(', ')} WHERE id = ?`, [...args, id]);
    const detail = `${c.name} · ${c.theme_color} → ${colour} · logo changed: ${logoChanged ? 'yes' : 'no'}`;
    await consoleAudit(req, { action: 'Theme changed', area: 'clients', detail, target_type: 'client', target_id: id });
    const changes = [];
    if (colourChanged) changes.push(['Brand colour', c.theme_color, colour]);
    if (logoChanged) changes.push(['Logo', c.has_logo ? 'Set' : 'None', has(b, 'logo_data_url') && b.logo_data_url ? 'New logo' : 'None']);
    await cAudit(req, id, { action: 'Theme changed', module: 'settings', record: 'Branding', summary: detail, changes });
  }
  res.json({ item: await clientItem(id) });
});

// ---- client admins
router.post('/clients/:id/admins', async (req, res) => {
  const id = idParam(req.params.id);
  const c = await one('SELECT id, name FROM client WHERE id = ?', [id]);
  if (!c) throw notFound();
  const name = str(req.body?.name, 120);
  const email = normEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  check([[name, 'name', M.fullName]]);
  emailRules(email, 'email');
  check([[passwordOk(password), 'password', passwordProblem(password)]]);
  if (await one('SELECT id FROM user WHERE client_id = ? AND email = ?', [id, email])) throw conflict(M.userExists, 'email');
  const role = await one('SELECT id FROM role WHERE client_id = ? AND locked = 1 ORDER BY id LIMIT 1', [id]);
  if (!role) throw notFound();
  const now = new Date();
  let uid;
  try {
    const r = await q(
      `INSERT INTO user (client_id, name, email, role_id, status, password_hash, invited_by_staff, created_at)
       VALUES (?,?,?,?,'active',?,?,?)`, [id, name, email, role.id, await hashPassword(password), req.staff.id, now]);
    uid = r.insertId;
  } catch (e) {
    if (e?.code === 'ER_DUP_ENTRY') throw conflict(M.userExists, 'email');
    throw e;
  }
  await consoleAudit(req, { action: 'Client admin added', area: 'clients', detail: `${name} <${email}> · ${c.name} · password set by iinovon`, target_type: 'user', target_id: uid });
  await cAudit(req, id, { action: 'User created', module: 'users', record: email, summary: `${name} added as Client admin · password set by iinovon` });
  const item = (await adminsOf(id)).find((a) => a.id === uid);
  res.status(201).json({ item });
});

// Edit a client admin's sign-in details: name, email and/or a new password (also activates an old, never-accepted invitation).
router.patch('/clients/:id/admins/:uid', async (req, res) => {
  const id = idParam(req.params.id), uid = idParam(req.params.uid);
  const u = await one(
    `SELECT u.id, u.name, u.email, u.status, u.password_hash, u.password_history, c.name AS client_name
     FROM user u JOIN client c ON c.id = u.client_id JOIN role r ON r.id = u.role_id WHERE u.id = ? AND u.client_id = ? AND r.locked = 1`, [uid, id]);
  if (!u) throw notFound();
  const b = req.body ?? {};
  const name = 'name' in b ? str(b.name, 120) : u.name;
  const email = 'email' in b ? normEmail(b.email) : u.email;
  const password = typeof b.password === 'string' ? b.password : '';
  check([[name, 'name', M.fullName]]);
  emailRules(email, 'email');
  if (password) check([[passwordOk(password), 'password', passwordProblem(password)]]);
  if (email !== u.email && await one('SELECT id FROM user WHERE client_id = ? AND email = ? AND id <> ?', [id, email, uid])) throw conflict(M.userExists, 'email');

  const changes = [];
  if (name !== u.name) changes.push(['Full name', u.name, name]);
  if (email !== u.email) changes.push(['Email', u.email, email]);
  if (changes.length) {
    await q('UPDATE user SET name = ?, email = ? WHERE id = ?', [name, email, uid]).catch((e) => {
      if (e?.code === 'ER_DUP_ENTRY') throw conflict(M.userExists, 'email');
      throw e;
    });
  }
  if (password) {
    await q(
      `UPDATE user SET password_hash = ?, password_history = ?, failed_logins = 0, locked_until = NULL,
         status = IF(status = 'invited', 'active', status), invite_token_hash = NULL, invite_expires_at = NULL WHERE id = ?`,
      [await hashPassword(password), JSON.stringify(nextHistory(u.password_hash, u.password_history)), uid]);
  }
  // A new email or password ends their sessions, so the old login stops working at once.
  if (password || email !== u.email) await endSessions({ user_id: uid, realm: 'client' });
  if (!changes.length && !password) return res.json({ item: (await adminsOf(id)).find((a) => a.id === uid) ?? null });

  const what = [...changes.map(([k]) => k.toLowerCase()), ...(password ? ['password'] : [])].join(', ');
  await consoleAudit(req, { action: 'Client admin sign-in changed', area: 'clients', detail: `${name} <${email}> · ${u.client_name} · changed ${what}`, target_type: 'user', target_id: uid });
  if (changes.length) await cAudit(req, id, { action: 'Edited', module: 'users', record: email, summary: 'Sign-in details changed by iinovon', changes });
  if (password) await cAudit(req, id, { action: 'Password set by admin', module: 'users', record: email, summary: `Set by iinovon · ${name} signed out everywhere` });
  res.json({ item: (await adminsOf(id)).find((a) => a.id === uid) ?? null });
});

// ---- full-access session in the client dashboard
router.post('/clients/:id/staff-session', async (req, res) => {
  const id = idParam(req.params.id);
  const c = await one('SELECT id, name FROM client WHERE id = ?', [id]);
  if (!c) throw notFound();
  const old = cookies(req)[COOKIE.client];
  if (old) await deleteSessionByToken(old);
  const { token } = await createSession(req, { realm: 'client', staff_id: req.staff.id, client_id: id, staff_access: true, hours: 1 });
  res.cookie(COOKIE.client, token, cookieOpts(3600_000));
  await consoleAudit(req, { action: 'Opened client dashboard', area: 'clients', detail: `${c.name} · full access for 1 hour`, target_type: 'client', target_id: id });
  await cAudit(req, id, { action: 'iinovon opened this dashboard', module: 'settings', record: req.staff.name, summary: 'Full access for 1 hour. Everything done is logged.' });
  res.json({ url: '/dashboard' });
});

// ---------------------------------------------------------------- industries
const INDUSTRY_COLS = `i.id, i.name, i.description, i.created_at, (SELECT COUNT(*) FROM client c WHERE c.industry_id = i.id) AS clients`;
const industryItem = async (id) => {
  const r = await one(`SELECT ${INDUSTRY_COLS} FROM industry i WHERE i.id = ?`, [id]);
  if (!r) throw notFound();
  return r;
};
function readIndustry(b, partial = false) {
  const out = {};
  if (!partial || has(b, 'name')) { out.name = str(b?.name, 80); check([[out.name, 'name', M.industryName]]); }
  if (!partial || has(b, 'description')) out.description = str(b?.description, 255) || null;
  return out;
}
const industryDup = (e) => { if (e?.code === 'ER_DUP_ENTRY') throw conflict(M.industryTaken, 'name'); throw e; };

router.get('/industries', async (req, res) => {
  const p = listParams(req, { name: 'x.name', clients: 'x.clients', created_at: 'x.created_at' }, 'name');
  const where = ['1=1'], args = [];
  if (p.q) { where.push('(i.name LIKE ? OR i.description LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`); }
  const from = `(SELECT ${INDUSTRY_COLS} FROM industry i WHERE ${where.join(' AND ')}) x`;
  const orderBy = req.query.sort ? p.orderBy : 'x.name ASC';
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM ${from}`, args);
  const items = await q(`SELECT x.* FROM ${from} ORDER BY ${orderBy}, x.id LIMIT ? OFFSET ?`, [...args, p.page_size, p.offset]);
  res.json({ items, total, page: p.page, page_size: p.page_size });
});

router.post('/industries', async (req, res) => {
  const v = readIndustry(req.body ?? {});
  const r = await q('INSERT INTO industry (name, description, created_at, created_by) VALUES (?,?,?,?)', [v.name, v.description, new Date(), req.staff.id])
    .catch(industryDup);
  await consoleAudit(req, { action: 'Industry added', area: 'industries', detail: v.name, target_type: 'industry', target_id: r.insertId });
  res.status(201).json({ item: await industryItem(r.insertId) });
});

router.patch('/industries/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const before = await industryItem(id);
  const after = readIndustry(req.body ?? {}, true);
  const keys = Object.keys(after).filter((k) => (after[k] ?? null) !== (before[k] ?? null));
  if (keys.length) {
    await q(`UPDATE industry SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => after[k]), id]).catch(industryDup);
    const detail = keys.map((k) => `${k === 'name' ? 'Name' : 'Description'}: ${before[k] ?? '—'} → ${after[k] ?? '—'}`).join('; ');
    await consoleAudit(req, { action: 'Industry edited', area: 'industries', detail: `${before.name} · ${detail}`.slice(0, 500), target_type: 'industry', target_id: id });
  }
  res.json({ item: await industryItem(id) });
});

router.delete('/industries/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const ind = await industryItem(id);
  if (ind.clients > 0) throw conflict(M.industryInUse);
  try {
    await q('DELETE FROM industry WHERE id = ?', [id]);
  } catch (e) {
    if (e?.code === 'ER_ROW_IS_REFERENCED_2') throw conflict(M.industryInUse); // a client was linked in the meantime
    throw e;
  }
  await consoleAudit(req, { action: 'Industry deleted', area: 'industries', detail: ind.name, target_type: 'industry', target_id: id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- stations
const STATION_COLS = `st.id, st.name, st.location, st.status, st.last_seen_at, st.token_hint, st.token_enc IS NOT NULL AS token_saved, st.created_at, st.revoked_at,
  cb.name AS created_by_name, rb.name AS revoked_by_name,
  (SELECT s2.name FROM encode_run er JOIN staff s2 ON s2.id = er.staff_id WHERE er.station_id = st.id ORDER BY er.started_at DESC, er.id DESC LIMIT 1) AS last_operator_name,
  (SELECT COUNT(*) FROM tag t WHERE t.station_id = st.id) AS tags`;
const STATION_FROM = 'station st LEFT JOIN staff cb ON cb.id = st.created_by LEFT JOIN staff rb ON rb.id = st.revoked_by';
const stationItem = async (id) => {
  const s = await one(`SELECT ${STATION_COLS} FROM ${STATION_FROM} WHERE st.id = ?`, [id]);
  if (!s) throw notFound();
  return s;
};

router.get('/stations', async (req, res) => {
  const p = listParams(req, { name: 'st.name', status: 'st.status', last_seen_at: 'st.last_seen_at', created_at: 'st.created_at' }, 'created_at');
  const where = ['1=1'], args = [];
  if (p.q) { where.push('(st.name LIKE ? OR st.location LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`); }
  if (['active', 'revoked'].includes(req.query.status)) { where.push('st.status = ?'); args.push(req.query.status); }
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM station st WHERE ${where.join(' AND ')}`, args);
  const items = await q(`SELECT ${STATION_COLS} FROM ${STATION_FROM} WHERE ${where.join(' AND ')} ORDER BY ${p.orderBy}, st.id DESC LIMIT ? OFFSET ?`, [...args, p.page_size, p.offset]);
  res.json({ items, total, page: p.page, page_size: p.page_size });
});

router.get('/stations/key-requests', async (req, res) => {
  const p = listParams(req, { at: 'kr.created_at' }, 'at');
  const where = ['1=1'], args = [];
  const num = (v) => (/^\d+$/.test(String(v ?? '')) ? Number(v) : null);
  if (num(req.query.station_id)) { where.push('kr.station_id = ?'); args.push(num(req.query.station_id)); }
  if (num(req.query.staff_id)) { where.push('kr.staff_id = ?'); args.push(num(req.query.staff_id)); }
  if (num(req.query.client_id)) { where.push('kr.client_id = ?'); args.push(num(req.query.client_id)); }
  if (num(req.query.key_batch_id)) { where.push('kr.key_batch_id = ?'); args.push(num(req.query.key_batch_id)); }
  if (req.query.key_batch) { where.push('kb.code = ?'); args.push(str(req.query.key_batch, 12)); }
  if (['released', 'refused'].includes(req.query.result)) { where.push('kr.result = ?'); args.push(req.query.result); }
  if (p.from) { where.push('kr.created_at >= ?'); args.push(p.from); }
  if (p.to) { where.push('kr.created_at <= ?'); args.push(p.to); }
  if (p.q) { where.push('(kr.serial LIKE ? OR kr.uid LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`); }
  const from = `key_request kr LEFT JOIN station st ON st.id = kr.station_id LEFT JOIN staff s ON s.id = kr.staff_id
    LEFT JOIN client c ON c.id = kr.client_id LEFT JOIN key_batch kb ON kb.id = kr.key_batch_id`;
  const cols = `kr.id, kr.created_at AS at, kr.station_id, st.name AS station_name, kr.staff_id, s.name AS operator_name,
    kr.client_id, c.name AS client_name, kb.code AS key_batch_code, kr.serial, kr.uid, kr.result, kr.reason, kr.ip`;
  if (p.csv) {
    const rows = await q(`SELECT ${cols} FROM ${from} WHERE ${where.join(' AND ')} ORDER BY ${p.orderBy}, kr.id DESC LIMIT 50000`, args);
    await consoleAudit(req, { action: 'Exported key requests', area: 'stations', detail: `${rows.length} rows` });
    return sendCsv(res, `key-requests-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['When (UTC)', (r) => r.at], ['Station', (r) => r.station_name], ['Operator', (r) => r.operator_name], ['Client', (r) => r.client_name],
      ['Key batch', (r) => r.key_batch_code], ['Serial', (r) => r.serial], ['UID', (r) => r.uid], ['Result', (r) => r.result], ['Reason', (r) => r.reason], ['IP address', (r) => r.ip],
    ], rows);
  }
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM ${from} WHERE ${where.join(' AND ')}`, args);
  const items = await q(`SELECT ${cols} FROM ${from} WHERE ${where.join(' AND ')} ORDER BY ${p.orderBy}, kr.id DESC LIMIT ? OFFSET ?`, [...args, p.page_size, p.offset]);
  res.json({ items, total, page: p.page, page_size: p.page_size });
});

router.post('/stations', async (req, res) => {
  const name = str(req.body?.name, 120), location = str(req.body?.location, 190);
  check([[name, 'name', M.stationName], [location, 'location', M.stationWhere]]);
  const token = stationToken();
  const hint = token.slice(0, 8);
  const r = await q('INSERT INTO station (name, location, token_hash, token_hint, token_enc, status, created_at, created_by) VALUES (?,?,?,?,?,\'active\',?,?)',
    [name, location, sha256(token), hint, encryptSecret(token), new Date(), req.staff.id]);
  await consoleAudit(req, { action: 'Station added', area: 'stations', detail: `${name} · ${location} · token ${hint}…`, target_type: 'station', target_id: r.insertId });
  res.status(201).json({ item: await stationItem(r.insertId), token });
});

router.patch('/stations/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const before = await stationItem(id);
  if (before.status === 'revoked') throw conflict(M.stationRevoked);
  const b = req.body ?? {}, after = {};
  if (has(b, 'name')) { after.name = str(b.name, 120); check([[after.name, 'name', M.stationName]]); }
  if (has(b, 'location')) { after.location = str(b.location, 190); check([[after.location, 'location', M.stationWhere]]); }
  const keys = Object.keys(after).filter((k) => after[k] !== before[k]);
  if (keys.length) {
    await q(`UPDATE station SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => after[k]), id]);
    const detail = keys.map((k) => `${k === 'name' ? 'Name' : 'Where'}: ${before[k]} → ${after[k]}`).join('; ');
    await consoleAudit(req, { action: 'Station edited', area: 'stations', detail: `${before.name} · ${detail}`.slice(0, 500), target_type: 'station', target_id: id });
  }
  res.json({ item: await stationItem(id) });
});

router.post('/stations/:id/revoke', async (req, res) => {
  const id = idParam(req.params.id);
  const s = await stationItem(id);
  if (s.status !== 'revoked') {
    await q("UPDATE station SET status = 'revoked', revoked_at = ?, revoked_by = ? WHERE id = ?", [new Date(), req.staff.id, id]);
    await q("DELETE FROM session WHERE realm = 'station' AND station_id = ?", [id]);
    await consoleAudit(req, { action: 'Station revoked', area: 'stations', detail: `${s.name} · ${s.location} · token ${s.token_hint}…`, target_type: 'station', target_id: id });
  }
  res.json({ item: await stationItem(id) });
});

// Full token, for the Copy button in the list. Audited so every reveal is on record.
router.get('/stations/:id/token', async (req, res) => {
  const id = idParam(req.params.id);
  const s = await one('SELECT id, name, location, status, token_hint, token_enc FROM station WHERE id = ?', [id]);
  if (!s) throw notFound();
  if (s.status === 'revoked') throw conflict(M.stationRevoked);
  if (!s.token_enc) throw conflict('This station’s token was made before tokens were saved. Make a new token once, then you can copy it any time.');
  await consoleAudit(req, { action: 'Station token copied', area: 'stations', detail: `${s.name} · ${s.location} · token ${s.token_hint}…`, target_type: 'station', target_id: id });
  res.json({ token: decryptSecret(s.token_enc) });
});

// New token: only the hash is kept, so the full token can't be shown again. Issue a fresh one instead,
// shown once; the old token stops working and the station signs in again with the new one.
router.post('/stations/:id/new-token', async (req, res) => {
  const id = idParam(req.params.id);
  const s = await stationItem(id);
  if (s.status === 'revoked') throw conflict(M.stationRevoked);
  const token = stationToken();
  const hint = token.slice(0, 8);
  await q('UPDATE station SET token_hash = ?, token_hint = ?, token_enc = ? WHERE id = ?', [sha256(token), hint, encryptSecret(token), id]);
  await q("DELETE FROM session WHERE realm = 'station' AND station_id = ?", [id]);
  await consoleAudit(req, { action: 'Station token replaced', area: 'stations', detail: `${s.name} · ${s.location} · token ${s.token_hint}… → ${hint}…`, target_type: 'station', target_id: id });
  res.json({ item: await stationItem(id), token });
});

// Delete: only a station that never encoded or asked for keys (e.g. added by mistake). One with history is revoked instead,
// so tags, runs and key requests keep pointing at a real station.
router.delete('/stations/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const s = await stationItem(id);
  const [{ n }] = await q(
    `SELECT (SELECT COUNT(*) FROM tag WHERE station_id = ?) + (SELECT COUNT(*) FROM encode_run WHERE station_id = ?)
          + (SELECT COUNT(*) FROM key_request WHERE station_id = ?) AS n`, [id, id, id]);
  if (n > 0) throw conflict(M.stationInUse);
  await q("DELETE FROM session WHERE realm = 'station' AND station_id = ?", [id]);
  await q('DELETE FROM station WHERE id = ?', [id]);
  await consoleAudit(req, { action: 'Station deleted', area: 'stations', detail: `${s.name} · ${s.location} · token ${s.token_hint}…`, target_type: 'station', target_id: id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- iinovon team
const TEAM_COLS = `id, name, email, role, status, last_sign_in_at, created_at, must_change_password,
  totp_secret_enc IS NOT NULL AS two_factor, locked_until`;
const shapeStaff = (req) => (s) => ({ ...s, two_factor: !!s.two_factor, must_change_password: !!s.must_change_password, is_self: s.id === req.staff.id });
async function staffRow(id) {
  const s = await one(`SELECT ${TEAM_COLS} FROM staff WHERE id = ?`, [id]);
  if (!s) throw notFound();
  return s;
}

router.get('/team', async (req, res) => {
  const p = listParams(req, { name: 'name', email: 'email', role: 'role', status: 'status', last_sign_in_at: 'last_sign_in_at', created_at: 'created_at' }, 'name');
  const where = ['1=1'], args = [];
  if (p.q) { where.push('(name LIKE ? OR email LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`); }
  if (['super_admin', 'operator'].includes(req.query.role)) { where.push('role = ?'); args.push(req.query.role); }
  if (['active', 'inactive'].includes(req.query.status)) { where.push('status = ?'); args.push(req.query.status); }
  const orderBy = req.query.sort ? p.orderBy : 'name ASC';
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM staff WHERE ${where.join(' AND ')}`, args);
  const rows = await q(`SELECT ${TEAM_COLS} FROM staff WHERE ${where.join(' AND ')} ORDER BY ${orderBy}, id LIMIT ? OFFSET ?`, [...args, p.page_size, p.offset]);
  res.json({ items: rows.map(shapeStaff(req)), total, page: p.page, page_size: p.page_size });
});

router.post('/team', async (req, res) => {
  const b = req.body ?? {};
  const name = str(b.name, 120), email = normEmail(b.email), role = b.role;
  const pw = typeof b.temp_password === 'string' ? b.temp_password : '';
  check([[name, 'name', M.fullName]]);
  emailRules(email, 'email');
  check([[['super_admin', 'operator'].includes(role), 'role', M.role], [passwordOk(pw), 'temp_password', M.tempPw]]);
  if (await one('SELECT id FROM staff WHERE email = ?', [email])) throw conflict(M.teamEmailTaken, 'email');
  let id;
  try {
    const r = await q(
      `INSERT INTO staff (name, email, role, status, password_hash, must_change_password, created_at, created_by) VALUES (?,?,?,'active',?,1,?,?)`,
      [name, email, role, await hashPassword(pw), new Date(), req.staff.id]);
    id = r.insertId;
  } catch (e) {
    if (e?.code === 'ER_DUP_ENTRY') throw conflict(M.teamEmailTaken, 'email');
    throw e;
  }
  await consoleAudit(req, { action: 'Teammate added', area: 'team', detail: `${name} <${email}> · ${ROLE_LABEL[role]} · temporary password must be changed`, target_type: 'staff', target_id: id });
  res.status(201).json({ item: shapeStaff(req)(await staffRow(id)) });
});

const notSelf = (req, id, message) => { if (id === req.staff.id) throw forbid(message); };
/** Sign a teammate out everywhere: console, station and any full-access client sessions. */
async function endAllStaffSessions(id) {
  await q('DELETE FROM session WHERE staff_id = ?', [id]);
  await q('DELETE FROM auth_pending WHERE staff_id = ?', [id]);
}

router.patch('/team/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const before = await staffRow(id);
  const b = req.body ?? {}, after = {};
  if (has(b, 'name')) { after.name = str(b.name, 120); check([[after.name, 'name', M.fullName]]); }
  if (has(b, 'email')) { after.email = normEmail(b.email); emailRules(after.email, 'email'); }
  if (has(b, 'role')) {
    check([[['super_admin', 'operator'].includes(b.role), 'role', M.role]]);
    if (b.role !== before.role) notSelf(req, id, 'You can’t change your own role.');
    after.role = b.role;
  }
  if (after.email && after.email !== before.email && (await one('SELECT id FROM staff WHERE email = ? AND id <> ?', [after.email, id]))) {
    throw conflict(M.teamEmailTaken, 'email');
  }
  const keys = Object.keys(after).filter((k) => after[k] !== before[k]);
  if (keys.length) {
    try {
      await q(`UPDATE staff SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => after[k]), id]);
    } catch (e) {
      if (e?.code === 'ER_DUP_ENTRY') throw conflict(M.teamEmailTaken, 'email');
      throw e;
    }
    // Privilege or sign-in email change: they sign in again (pending reset links for the old address stop working too).
    if (keys.includes('role') || keys.includes('email')) {
      if (id === req.staff.id) await endSessions({ staff_id: id, exceptId: req.session.id }); // own email: keep this tab signed in
      else await endAllStaffSessions(id);
    }
    if (keys.includes('email')) await q("UPDATE password_reset SET used_at = ? WHERE realm = 'console' AND staff_id = ? AND used_at IS NULL", [new Date(), id]);
    const label = { name: 'Name', email: 'Email', role: 'Role' };
    const show = (k, v) => (k === 'role' ? ROLE_LABEL[v] : v);
    const detail = keys.map((k) => `${label[k]}: ${show(k, before[k])} → ${show(k, after[k])}`).join('; ');
    await consoleAudit(req, { action: 'Teammate edited', area: 'team', detail: `${before.name} · ${detail}`.slice(0, 500), target_type: 'staff', target_id: id });
  }
  res.json({ item: shapeStaff(req)(await staffRow(id)) });
});

router.delete('/team/:id', async (req, res) => {
  const id = idParam(req.params.id);
  notSelf(req, id, 'You can’t delete yourself.');
  const s = await staffRow(id);
  await endAllStaffSessions(id);
  await q("DELETE FROM password_reset WHERE realm = 'console' AND staff_id = ?", [id]);
  await q('DELETE FROM staff WHERE id = ?', [id]);
  await consoleAudit(req, { action: 'Teammate deleted', area: 'team', detail: `${s.name} <${s.email}> · ${ROLE_LABEL[s.role]}`, target_type: 'staff', target_id: id });
  res.json({ ok: true });
});

router.post('/team/:id/activate', async (req, res) => {
  const id = idParam(req.params.id);
  const s = await staffRow(id);
  if (s.status !== 'active') {
    await q("UPDATE staff SET status = 'active', failed_logins = 0, locked_until = NULL WHERE id = ?", [id]);
    await consoleAudit(req, { action: 'Teammate activated', area: 'team', detail: `${s.name} <${s.email}>`, target_type: 'staff', target_id: id });
  }
  res.json({ item: shapeStaff(req)(await staffRow(id)) });
});

router.post('/team/:id/deactivate', async (req, res) => {
  const id = idParam(req.params.id);
  notSelf(req, id, 'You can’t deactivate yourself.');
  const s = await staffRow(id);
  if (s.status !== 'inactive') {
    await q("UPDATE staff SET status = 'inactive' WHERE id = ?", [id]);
    await endAllStaffSessions(id);
    await consoleAudit(req, { action: 'Teammate deactivated', area: 'team', detail: `${s.name} <${s.email}> · signed out everywhere`, target_type: 'staff', target_id: id });
  }
  res.json({ item: shapeStaff(req)(await staffRow(id)) });
});

// Set a teammate's password directly (no email needed). Clears any lockout and signs them out everywhere.
router.post('/team/:id/set-password', async (req, res) => {
  const id = idParam(req.params.id);
  notSelf(req, id, 'Change your own password on My profile.');
  const s = await one(`SELECT ${TEAM_COLS}, password_hash, password_history FROM staff WHERE id = ?`, [id]);
  if (!s) throw notFound();
  const pw = typeof req.body?.password === 'string' ? req.body.password : '';
  const mustChange = req.body?.must_change === true;
  check([[passwordOk(pw), 'password', passwordProblem(pw)]]);
  await q('UPDATE staff SET password_hash = ?, password_history = ?, must_change_password = ?, failed_logins = 0, locked_until = NULL WHERE id = ?',
    [await hashPassword(pw), JSON.stringify(nextHistory(s.password_hash, s.password_history)), mustChange ? 1 : 0, id]);
  await q("UPDATE password_reset SET used_at = ? WHERE realm = 'console' AND staff_id = ? AND used_at IS NULL", [new Date(), id]);
  await endSessions({ staff_id: id });
  await consoleAudit(req, {
    action: 'Temporary password set', area: 'team', target_type: 'staff', target_id: id,
    detail: `${s.name} <${s.email}> · set by a Super Admin${mustChange ? ' · must change it at next sign-in' : ''} · signed out everywhere`,
  });
  res.json({ item: await staffRow(id) });
});

router.post('/team/:id/send-reset', async (req, res) => {
  const id = idParam(req.params.id);
  notSelf(req, id, 'Change your own password on My profile.');
  const s = await staffRow(id);
  if (s.status !== 'active') throw conflict('Activate this teammate before sending a reset link.');
  const token = randomToken();
  const now = new Date();
  await q("UPDATE password_reset SET used_at = ? WHERE realm = 'console' AND staff_id = ? AND used_at IS NULL", [now, id]);
  await q("INSERT INTO password_reset (token_hash, realm, staff_id, created_at, expires_at) VALUES (?, 'console', ?, ?, ?)",
    [sha256(token), id, now, new Date(now.getTime() + 30 * 60_000)]);
  await sendMail('reset', s.email, { name: s.name, link: webUrl(`/console/reset/${token}`) });
  await consoleAudit(req, { action: 'Password reset sent', area: 'team', detail: `${s.name} <${s.email}> · link works once, for 30 minutes`, target_type: 'staff', target_id: id });
  res.json({ ok: true });
});

router.post('/team/:id/reset-2fa', async (req, res) => {
  const id = idParam(req.params.id);
  notSelf(req, id, 'Ask another Super Admin to reset your two-factor.');
  const s = await staffRow(id);
  await q('UPDATE staff SET totp_secret_enc = NULL, recovery_codes = NULL WHERE id = ?', [id]);
  await endAllStaffSessions(id);
  await consoleAudit(req, { action: 'Two-factor reset', area: 'team', detail: `${s.name} <${s.email}> · sets it up again at next sign-in`, target_type: 'staff', target_id: id });
  res.json({ item: shapeStaff(req)(await staffRow(id)) });
});

// ---------------------------------------------------------------- email settings
const SECURITY = ['starttls', 'ssl', 'none'];
const SECURITY_LABEL = { starttls: 'STARTTLS', ssl: 'SSL/TLS', none: 'None' };
/** What the page sees. The password itself never leaves the server. */
const shapeMail = (c, row) => ({
  source: c.source, enabled: c.enabled, host: c.host, port: c.port, security: c.security, username: c.username,
  has_password: !!c.password, from_name: c.from_name, from_email: c.from_email, support_email: c.support_email,
  updated_at: row?.updated_at ?? null, updated_by_name: row?.updated_by_name ?? null,
});
const mailRow = () => one('SELECT e.updated_at, s.name AS updated_by_name FROM email_settings e LEFT JOIN staff s ON s.id = e.updated_by WHERE e.id = 1');

/** Reads and checks the form. password: undefined/'' keeps the saved one, null clears it. */
function readMail(b, current) {
  const host = str(b.host, 190) || null;
  const port = Number(b.port);
  const security = SECURITY.includes(b.security) ? b.security : null;
  const from_email = normEmail(b.from_email) || null;
  const support_email = normEmail(b.support_email) || null;
  const enabled = b.enabled !== false;
  check([
    [!enabled || host, 'host', 'Enter the SMTP server, like smtp.gmail.com'],
    [!host || /^[A-Za-z0-9.-]+$/.test(host), 'host', 'Enter a server name like smtp.gmail.com'],
    [Number.isInteger(port) && port >= 1 && port <= 65535, 'port', 'Enter a port from 1 to 65535'],
    [security, 'security', 'Choose the connection security'],
    [!enabled || from_email, 'from_email', 'Enter the address emails come from'],
    [!from_email || isEmail(from_email), 'from_email', M.validEmail],
    [!support_email || isEmail(support_email), 'support_email', M.validEmail],
  ]);
  let password = current?.password ?? null;
  if (b.password === null) password = null;
  else if (typeof b.password === 'string' && b.password !== '') password = b.password.slice(0, 300);
  return {
    enabled, host, port, security, username: str(b.username, 190) || null, password,
    from_name: str(b.from_name, 120) || null, from_email, support_email,
  };
}

router.get('/settings/email', async (_req, res) => {
  res.json({ item: shapeMail(await mailConfig(), await mailRow()) });
});

router.put('/settings/email', async (req, res) => {
  const before = await mailConfig();
  const v = readMail(req.body ?? {}, before);
  await q(
    `INSERT INTO email_settings (id, enabled, host, port, security, username, password_enc, from_name, from_email, support_email, updated_at, updated_by)
     VALUES (1,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), host = VALUES(host), port = VALUES(port), security = VALUES(security),
       username = VALUES(username), password_enc = VALUES(password_enc), from_name = VALUES(from_name), from_email = VALUES(from_email),
       support_email = VALUES(support_email), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)`,
    [v.enabled ? 1 : 0, v.host, v.port, v.security, v.username, v.password ? encryptSecret(v.password) : null,
      v.from_name, v.from_email, v.support_email, new Date(), req.staff.id]);
  const labels = { enabled: 'Sending', host: 'Server', port: 'Port', security: 'Security', username: 'Username', from_name: 'From name', from_email: 'From email', support_email: 'Support email' };
  const show = (k, x) => (k === 'enabled' ? (x ? 'On' : 'Off') : k === 'security' ? SECURITY_LABEL[x] : x ?? '—');
  const parts = Object.keys(labels).filter((k) => (before[k] ?? null) !== (v[k] ?? null)).map((k) => `${labels[k]}: ${show(k, before[k])} → ${show(k, v[k])}`);
  if ((before.password ?? null) !== (v.password ?? null)) parts.push(v.password ? 'Password changed' : 'Password removed');
  if (before.source === 'env') parts.unshift('Moved from .env to the console');
  if (parts.length) await consoleAudit(req, { action: 'Email settings changed', area: 'settings', detail: parts.join('; ').slice(0, 500), target_type: 'settings', target_id: 1 });
  res.json({ item: shapeMail(await mailConfig(), await mailRow()) });
});

/** Sends a test with the form as it is now (saved or not). The typed password is used when given, else the saved one. */
router.post('/settings/email/test', async (req, res) => {
  const b = req.body ?? {};
  const to = normEmail(b.to);
  check([[to, 'to', 'Enter where to send the test'], [isEmail(to), 'to', M.validEmail]]);
  const v = readMail({ ...b, enabled: true }, await mailConfig());
  const r = await sendTestMail(v, to);
  await consoleAudit(req, {
    action: r.ok ? 'Test email sent' : 'Test email failed', area: 'settings',
    detail: `To ${to} via ${v.host}:${v.port}${r.ok ? '' : ` · ${r.error}`}`.slice(0, 500), target_type: 'settings', target_id: 1,
  });
  res.json(r.ok ? r : { ok: false, error: friendlyMailError(r.error, v), detail: r.error });
});

/** Turns a raw SMTP/socket error into a sentence the console can show. The raw text stays in `detail` and the audit row. */
function friendlyMailError(raw = '', v = {}) {
  const e = String(raw);
  const at = `${v.host}:${v.port}`;
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(e)) return `We couldn’t find the mail server ${v.host}. Check the SMTP server name.`;
  if (/ECONNREFUSED/i.test(e)) return `${at} refused the connection. Check the port and that the server accepts mail from here.`;
  if (/ETIMEDOUT|timeout|Greeting never received/i.test(e)) return `${at} didn’t answer in time. Check the server, the port and any firewall.`;
  if (/wrong version number|ssl3_get_record|EPROTO/i.test(e)) return 'The security setting doesn’t match the port. Try STARTTLS with 587 or SSL/TLS with 465.';
  if (/certificate|self[- ]signed|CERT_/i.test(e)) return 'The mail server’s security certificate isn’t trusted.';
  if (/EAUTH|Invalid login|535|534|authentication/i.test(e)) return 'The mail server refused the username or password. For Gmail, use an app password.';
  if (/Enter the/.test(e)) return e;
  return `The mail server refused it: ${e}`;
}

// ---------------------------------------------------------------- backups
const KIND_LABEL = { manual: 'Manual', scheduled: 'Scheduled', pre_restore: 'Safety copy before restore', uploaded: 'Uploaded', client_export: 'Client data export' };
const shapeBackup = (r) => r && ({ ...r, has_file: r.kind !== 'client_export' && r.status === 'done' });
const fullBackup = async (id) => {
  const r = await backupItem(id);
  if (!r) throw notFound();
  return r;
};
const fileGone = () => new HttpError(410, 'gone', 'The backup file is missing from the server.');
const badFile = (e) => { if (e instanceof BackupFileError) throw bad('file', e.message); throw e; };

router.get('/backups', async (req, res) => {
  const p = listParams(req, { created_at: 'b.created_at', size_bytes: 'b.size_bytes', kind: 'b.kind' }, 'created_at');
  const where = ['1=1'], args = [];
  if (Object.hasOwn(KIND_LABEL, req.query.kind)) { where.push('b.kind = ?'); args.push(req.query.kind); }
  if (/^\d{1,9}$/.test(String(req.query.client_id ?? ''))) { where.push('b.client_id = ?'); args.push(Number(req.query.client_id)); }
  if (p.from) { where.push('b.created_at >= ?'); args.push(p.from); }
  if (p.to) { where.push('b.created_at <= ?'); args.push(p.to); }
  const from = `backup b LEFT JOIN staff s ON s.id = b.created_by LEFT JOIN client c ON c.id = b.client_id LEFT JOIN user u ON u.id = b.created_by_user`;
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM ${from} WHERE ${where.join(' AND ')}`, args);
  const items = await q(
    `SELECT ${BACKUP_COLS}, b.client_id, c.name AS client_name, u.name AS created_by_user_name FROM ${from}
     WHERE ${where.join(' AND ')} ORDER BY ${p.orderBy}, b.id DESC LIMIT ? OFFSET ?`, [...args, p.page_size, p.offset]);
  const s = await scheduleSettings();
  res.json({
    items: items.map(shapeBackup), total, page: p.page, page_size: p.page_size,
    schedule: { ...s, next_run_at: s.enabled ? nextSlot(s) : null },
  });
});

router.post('/backups', async (req, res) => {
  const note = str(req.body?.note, 200) || null;
  const item = await createBackup({ kind: 'manual', staff: req.staff, note });
  await consoleAudit(req, { action: 'Backup taken', area: 'backups', detail: `${item.row_count} rows · ${item.file_name}${note ? ` · ${note}` : ''}`, target_type: 'backup', target_id: item.id });
  res.status(201).json({ item: shapeBackup(item) });
});

router.get('/backups/:id/download', async (req, res) => {
  const b = await fullBackup(idParam(req.params.id));
  const p = await backupFile(b);
  if (!p) throw fileGone();
  await consoleAudit(req, { action: 'Backup downloaded', area: 'backups', detail: b.file_name, target_type: 'backup', target_id: b.id });
  res.download(p, b.file_name);
});

router.delete('/backups/:id', async (req, res) => {
  const b = await fullBackup(idParam(req.params.id));
  if (b.kind === 'client_export') throw conflict('Client exports are a record of who downloaded what, so they stay.');
  await deleteBackupFile(b);
  await q('DELETE FROM backup WHERE id = ?', [b.id]);
  await consoleAudit(req, { action: 'Backup deleted', area: 'backups', detail: `${KIND_LABEL[b.kind]} · ${b.file_name}`, target_type: 'backup', target_id: b.id });
  res.json({ ok: true });
});

// Upload: the raw .json.gz bytes (Content-Type: application/octet-stream), file name in ?name=
router.post('/backups/upload', express.raw({ type: 'application/octet-stream', limit: '500mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw bad('file', 'Choose a backup file (.json.gz).');
  const item = await saveUploadedBackup(req.body, req.staff, str(req.query.name, 120)).catch(badFile);
  await consoleAudit(req, { action: 'Backup uploaded', area: 'backups', detail: `${str(req.query.name, 120) || 'file'} · ${item.row_count} rows`, target_type: 'backup', target_id: item.id });
  res.status(201).json({ item: shapeBackup(item) });
});

router.post('/backups/:id/restore', async (req, res) => {
  const b = await fullBackup(idParam(req.params.id));
  if (b.kind === 'client_export' || b.status !== 'done') throw conflict('Only a finished full backup can be restored.');
  check([[str(req.body?.confirm, 20) === 'RESTORE', 'confirm', 'Type RESTORE to confirm']]);
  if (!(await backupFile(b))) throw fileGone();
  // A safety copy first, so the restore itself can be undone.
  const safety = await createBackup({ kind: 'pre_restore', staff: req.staff, note: `Before restoring backup #${b.id}` });
  const r = await restoreBackup(b).catch(badFile);
  const rows = Object.values(r.tables).reduce((a, n) => a + n, 0);
  await consoleAudit(req, {
    action: 'Database restored', area: 'backups',
    detail: `From ${b.file_name} (taken ${r.taken_at}) · ${rows} rows · safety copy #${safety.id} taken first · everyone signed out`,
    target_type: 'backup', target_id: b.id,
  });
  res.clearCookie(COOKIE.console, cookieOpts());
  res.json({ ok: true, rows, safety_backup_id: safety.id });
});

router.put('/backups/schedule', async (req, res) => {
  const b = req.body ?? {};
  const v = {
    enabled: b.enabled ? 1 : 0,
    frequency: ['daily', 'weekly'].includes(b.frequency) ? b.frequency : null,
    weekday: Number(b.weekday),
    time_pk: typeof b.time_pk === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time_pk) ? b.time_pk : null,
    keep_last: Number(b.keep_last),
  };
  check([
    [v.frequency, 'frequency', 'Choose daily or weekly'],
    [Number.isInteger(v.weekday) && v.weekday >= 0 && v.weekday <= 6, 'weekday', 'Choose a day'],
    [v.time_pk, 'time_pk', 'Enter a time like 02:00'],
    [Number.isInteger(v.keep_last) && v.keep_last >= 1 && v.keep_last <= 365, 'keep_last', 'Keep between 1 and 365 backups'],
  ]);
  const before = await scheduleSettings();
  // Optional extra copy folder on the server computer. Left out of the body = unchanged; empty = off.
  if (b.copy_dir !== undefined && b.copy_dir !== null && typeof b.copy_dir !== 'string') throw bad('copy_dir', 'Enter a folder path, or leave it empty.');
  v.copy_dir = b.copy_dir === undefined ? before.copy_dir : await checkCopyDir(b.copy_dir).catch((e) => {
    if (e instanceof CopyDirError) throw bad('copy_dir', e.message);
    throw e;
  });
  await q(
    `INSERT INTO backup_settings (id, enabled, frequency, weekday, time_pk, keep_last, copy_dir, updated_at, updated_by) VALUES (1,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), frequency = VALUES(frequency), weekday = VALUES(weekday), time_pk = VALUES(time_pk),
       keep_last = VALUES(keep_last), copy_dir = VALUES(copy_dir), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)`,
    [v.enabled, v.frequency, v.weekday, v.time_pk, v.keep_last, v.copy_dir, new Date(), req.staff.id]);
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const describe = (x) => `${x.enabled ? `${x.frequency === 'weekly' ? `Every ${DAYS[x.weekday]}` : 'Every day'} at ${x.time_pk} PKT, keep ${x.keep_last}` : 'Off'}`
    + `${x.copy_dir ? `, copy to ${x.copy_dir}` : ''}`;
  if (describe(before) !== describe(v)) {
    await consoleAudit(req, { action: 'Backup schedule changed', area: 'backups', detail: `${describe(before)} → ${describe(v)}`.slice(0, 500), target_type: 'settings', target_id: 1 });
  }
  const s = await scheduleSettings();
  res.json({ schedule: { ...s, next_run_at: s.enabled ? nextSlot(s) : null } });
});

// ---------------------------------------------------------------- console audit
router.get('/audit/filters', async (_req, res) => {
  const people = await q(
    `SELECT a.staff_id AS id, COALESCE(s.name, MAX(a.staff_name)) AS name
     FROM console_audit a LEFT JOIN staff s ON s.id = a.staff_id WHERE a.staff_id IS NOT NULL GROUP BY a.staff_id, s.name ORDER BY name`);
  const actions = (await q('SELECT DISTINCT action FROM console_audit ORDER BY action')).map((r) => r.action);
  res.json({ people, actions, areas: AREAS });
});

router.get('/audit', async (req, res) => {
  const p = listParams(req, { at: 'a.at' }, 'at');
  const where = ['1=1'], args = [];
  if (/^\d+$/.test(String(req.query.staff_id ?? ''))) { where.push('a.staff_id = ?'); args.push(Number(req.query.staff_id)); }
  if (typeof req.query.action === 'string' && req.query.action) { where.push('a.action = ?'); args.push(str(req.query.action, 80)); }
  if (AREAS.includes(req.query.area)) { where.push('a.area = ?'); args.push(req.query.area); }
  if (p.from) { where.push('a.at >= ?'); args.push(p.from); }
  if (p.to) { where.push('a.at <= ?'); args.push(p.to); }
  if (p.q) { where.push('(a.detail LIKE ? OR a.staff_name LIKE ? OR a.action LIKE ?)'); args.push(`%${p.q}%`, `%${p.q}%`, `%${p.q}%`); }
  const cols = 'a.id, a.at, a.staff_id, a.staff_name, a.action, a.area, a.detail, a.target_type, a.target_id, a.ip, a.device';
  if (p.csv) {
    const rows = await q(`SELECT ${cols} FROM console_audit a WHERE ${where.join(' AND ')} ORDER BY ${p.orderBy}, a.id DESC LIMIT 50000`, args);
    const f = [req.query.staff_id && `person ${req.query.staff_id}`, req.query.action && `action “${str(req.query.action, 80)}”`, AREAS.includes(req.query.area) && `area ${req.query.area}`,
      req.query.from && `from ${req.query.from}`, req.query.to && `to ${req.query.to}`].filter(Boolean).join(', ');
    await consoleAudit(req, { action: 'Exported audit trail', area: 'profile', detail: `${rows.length} entries${f ? ` · ${f}` : ''}` });
    return sendCsv(res, `console-audit-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['When (UTC)', (r) => r.at], ['Who', (r) => r.staff_name ?? 'System'], ['Action', (r) => r.action], ['Area', (r) => r.area],
      ['Detail', (r) => r.detail], ['IP address', (r) => r.ip], ['Device', (r) => r.device],
    ], rows);
  }
  const [{ total }] = await q(`SELECT COUNT(*) AS total FROM console_audit a WHERE ${where.join(' AND ')}`, args);
  const items = await q(`SELECT ${cols} FROM console_audit a WHERE ${where.join(' AND ')} ORDER BY ${p.orderBy}, a.id DESC LIMIT ? OFFSET ?`, [...args, p.page_size, p.offset]);
  res.json({ items: items.map((r) => ({ ...r, staff_name: r.staff_name ?? 'System' })), total, page: p.page, page_size: p.page_size });
});

export default router;
