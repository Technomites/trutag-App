// Console API end-to-end: runs the console routers in-process on a random port against the dev MySQL.
//   npm test -w server   (or: node --env-file-if-exists=server/.env --test server/test/console.test.js)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { errorHandler, csrfGuard } from '../src/lib/http.js';
import { authRouter } from '../src/lib/authflow.js';
import consoleRoutes from '../src/routes/console.js';
import { pool, one } from '../src/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.join(here, '..');
const run = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const letters = () => Array.from({ length: 4 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const svg = (s) => `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
const PW = `Strong#Pass${run}1`;

let server, base;
const jar = {};
function storeCookies(res) {
  for (const c of res.headers.getSetCookie()) {
    const [pair, ...attrs] = c.split(';');
    const i = pair.indexOf('=');
    const k = pair.slice(0, i).trim(), v = pair.slice(i + 1).trim();
    if (!v || attrs.some((a) => /expires=Thu, 01 Jan 1970/i.test(a))) delete jar[k]; else jar[k] = v;
  }
}
async function api(method, url, body, { raw = false } = {}) {
  const headers = { 'X-Requested-With': 'trutag', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130 console-test' };
  const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  storeCookies(res);
  if (raw) return res;
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, body: json, text, headers: res.headers };
}

before(async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/console/api', csrfGuard);
  app.use('/console/api/auth', authRouter('console'));
  app.use('/console/api', consoleRoutes);
  app.use(errorHandler);
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  try {
    // Remove what this run created (console_audit rows are append-only and are kept).
    const ids = (await pool.query('SELECT id FROM staff WHERE email IN (?, ?)', [me.email, `op-${run}@test.iinovon.local`]))[0].map((r) => r.id);
    await pool.query('DELETE FROM station WHERE name LIKE ?', [`PC ${run}%`]);
    if (ids.length) {
      await pool.query('DELETE FROM session WHERE staff_id IN (?)', [ids]);
      await pool.query('DELETE FROM auth_pending WHERE staff_id IN (?)', [ids]);
      await pool.query("DELETE FROM password_reset WHERE realm = 'console' AND staff_id IN (?)", [ids]);
      await pool.query("DELETE FROM sign_in_event WHERE realm = 'console' AND staff_id IN (?)", [ids]);
      await pool.query('DELETE FROM staff WHERE id IN (?)', [ids]);
    }
    await pool.query('DELETE FROM email_outbox WHERE to_email LIKE ?', [`%${run}%`]);
  } finally {
    await pool.end();
  }
});

const me = { email: `sa-${run}@test.iinovon.local`, name: `Test Admin ${run}` };
const state = {};

test('staff:create prints a one-time setup link; reset sets the password once', async () => {
  const out = execFileSync(process.execPath, ['--env-file-if-exists=.env', 'src/createStaff.js', me.email, me.name, 'super_admin'], { cwd: serverDir, encoding: 'utf8' });
  const token = /\/console\/reset\/([A-Za-z0-9_-]+)/.exec(out)?.[1];
  assert.ok(token, out);
  let r = await api('GET', `/console/api/reset/${token}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.email, me.email);
  r = await api('POST', '/console/api/reset', { token, new_password: 'short' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.field, 'new_password');
  r = await api('POST', '/console/api/reset', { token, new_password: PW });
  assert.equal(r.status, 200);
  r = await api('POST', '/console/api/reset', { token, new_password: PW + 'x' });
  assert.equal(r.status, 410);
  assert.equal((await api('GET', '/console/api/me')).status, 401);
});

test('Super Admin signs in with email and password only', async () => {
  let r = await api('POST', '/console/api/auth/sign-in', { email: me.email, password: 'Wrong#Pass12345' });
  assert.equal(r.status, 401);
  r = await api('POST', '/console/api/auth/sign-in', { email: me.email, password: PW });
  assert.equal(r.status, 200);
  assert.equal(r.body.next, 'done');
  assert.ok(jar.ts_console);
  r = await api('GET', '/console/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.body.email, me.email);
  assert.equal(r.body.role, 'super_admin');
  state.myId = r.body.id;
});

test('profile: rename and wrong current password', async () => {
  let r = await api('PATCH', '/console/api/me', { name: `${me.name} R` });
  assert.equal(r.body.item.name, `${me.name} R`);
  r = await api('POST', '/console/api/me/password', { current_password: 'Nope#12345678', new_password: PW + 'Z' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.message, 'That isn’t your current password');
  r = await api('POST', '/console/api/me/password', { current_password: PW, new_password: PW });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.message, 'Choose a password you haven’t used here');
});

test('clients: validation, create, conflicts, list, detail, logo', async () => {
  let r = await api('POST', '/console/api/clients', { name: '', code: 'AB', admin: { name: 'x', email: 'x@y.co' } });
  assert.equal(r.body.error.message, 'Enter the brand name');
  r = await api('POST', '/console/api/clients', { name: 'X', code: 'A1', admin: { name: 'x', email: 'x@y.co' } });
  assert.equal(r.body.error.message, 'Use 2–4 letters');
  r = await api('POST', '/console/api/clients', { name: 'X', code: 'ABCD', logo_data_url: svg('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), admin: { name: 'x', email: 'x@y.co' } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.field, 'logo_data_url');
  r = await api('POST', '/console/api/clients', { name: 'X', code: 'ABCD', logo_data_url: svg('<svg xmlns="http://www.w3.org/2000/svg"><a href="https://evil.example">x</a></svg>'), admin: { name: 'x', email: 'x@y.co' } });
  assert.equal(r.status, 400);
  for (const evil of [
    '<svg xmlns="http://www.w3.org/2000/svg"><a><animate attributeName="href" values="&#106;avascript:alert(1)"/><text>x</text></a></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="onmouseover" to="alert(1)"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
  ]) {
    r = await api('POST', '/console/api/clients', { name: 'X', code: 'ABCD', logo_data_url: svg(evil), admin: { name: 'x', email: 'x@y.co' } });
    assert.equal(r.status, 400, evil);
    assert.equal(r.body.error.field, 'logo_data_url');
  }

  state.code = letters();
  state.clientName = `Brand ${run}`;
  state.adminEmail = `admin-${run}@brand.test`;
  r = await api('POST', '/console/api/clients', {
    name: state.clientName, code: state.code.toLowerCase(), website: 'brand.test', theme_color: '#123abc', logo_data_url: PNG,
    admin: { name: 'Client Admin', email: state.adminEmail, password: 'weak' },
  });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.field, 'admin.password');
  r = await api('POST', '/console/api/clients', {
    name: state.clientName, code: state.code.toLowerCase(), website: 'brand.test', theme_color: '#123abc', logo_data_url: PNG,
    admin: { name: 'Client Admin', email: state.adminEmail, password: PW },
  });
  if (r.status === 409) { // random code collided with an older run; try once more
    state.code = letters();
    r = await api('POST', '/console/api/clients', { name: state.clientName, code: state.code, logo_data_url: PNG, theme_color: '#123abc', admin: { name: 'Client Admin', email: state.adminEmail, password: PW } });
  }
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.item.code, state.code);
  assert.equal(r.body.item.theme_color, '#123ABC');
  assert.ok(r.body.item.logo_url);
  state.clientId = r.body.item.id;

  // The first Client admin gets the password set here (no invitation).
  const u = await one('SELECT status, password_hash, invite_token_hash FROM user WHERE client_id = ? AND email = ?', [state.clientId, state.adminEmail]);
  assert.equal(u.status, 'active');
  assert.ok(u.password_hash);
  assert.equal(u.invite_token_hash, null);

  r = await api('POST', '/console/api/clients', { name: 'Other', code: state.code, admin: { name: 'x', email: 'x@y.co', password: PW } });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.field, 'code');
  assert.equal(r.body.error.message, 'Another client already uses this code');

  r = await api('GET', `/console/api/clients?q=${state.code}`);
  assert.equal(r.status, 200);
  assert.ok(r.body.items.some((c) => c.id === state.clientId));
  r = await api('GET', '/console/api/clients?status=paused&page_size=5');
  assert.ok(r.body.items.every((c) => c.status === 'paused'));

  r = await api('GET', `/console/api/clients/${state.clientId}`);
  assert.equal(r.body.admins.length, 1);
  assert.equal(r.body.admins[0].email, state.adminEmail);
  assert.equal(r.body.counts.tags, 0);

  const logo = await api('GET', r.body.item.logo_url.replace('/console/api', '/console/api'), undefined, { raw: true });
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/png');

  r = await api('PATCH', `/console/api/clients/${state.clientId}`, { status: 'paused' });
  assert.equal(r.body.item.status, 'paused');
  r = await api('PATCH', `/console/api/clients/${state.clientId}`, { status: 'active' });
  assert.equal(r.body.item.status, 'active');
});

test('theme, client admins (password set by iinovon), staff session', async () => {
  let r = await api('PUT', `/console/api/clients/${state.clientId}/theme`, { theme_color: '#FF0000', logo_data_url: svg('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><metadata>x</metadata><rect width="1" height="1"/></svg>') });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.item.theme_color, '#FF0000');
  assert.equal(r.body.item.logo_mime, 'image/svg+xml');
  r = await api('PUT', `/console/api/clients/${state.clientId}/theme`, { theme_color: 'red' });
  assert.equal(r.status, 400);

  r = await api('POST', `/console/api/clients/${state.clientId}/admins`, { name: 'Dup', email: state.adminEmail, password: PW });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.message, 'This email already has an account. Open it from the Users list instead');
  r = await api('POST', `/console/api/clients/${state.clientId}/admins`, { name: 'Second Admin', email: `admin2-${run}@brand.test`, password: PW });
  assert.equal(r.status, 201);
  assert.equal(r.body.item.status, 'active');
  const uid = r.body.item.id;
  const before = await one('SELECT password_hash FROM user WHERE id = ?', [uid]);
  r = await api('PATCH', `/console/api/clients/${state.clientId}/admins/${uid}`, { password: 'weak' });
  assert.equal(r.status, 400);
  r = await api('PATCH', `/console/api/clients/${state.clientId}/admins/${uid}`, { password: PW + 'N' });
  assert.equal(r.status, 200, r.text);
  const afterRow = await one('SELECT password_hash FROM user WHERE id = ?', [uid]);
  assert.notEqual(before.password_hash, afterRow.password_hash);

  r = await api('POST', `/console/api/clients/${state.clientId}/staff-session`);
  assert.equal(r.status, 200);
  assert.equal(r.body.url, '/dashboard');
  assert.ok(jar.ts_client);
  const s = await one("SELECT staff_access, client_id, expires_at FROM session WHERE realm = 'client' AND staff_id = ? ORDER BY id DESC LIMIT 1", [state.myId]);
  assert.equal(s.staff_access, 1);
  assert.equal(s.client_id, state.clientId);
});

test('stations: add (token once), list, edit, revoke, key requests', async () => {
  let r = await api('POST', '/console/api/stations', { name: '', location: 'x' });
  assert.equal(r.body.error.message, 'Name the station');
  r = await api('POST', '/console/api/stations', { name: 'x', location: '' });
  assert.equal(r.body.error.message, 'Say where the station is');
  r = await api('POST', '/console/api/stations', { name: `PC ${run}`, location: 'Lahore office' });
  assert.equal(r.status, 201);
  assert.match(r.body.token, /^stn_[A-Za-z0-9_-]{40}$/);
  assert.equal(r.body.item.token_hint, r.body.token.slice(0, 8));
  assert.equal(r.body.item.token_hash, undefined);
  const id = r.body.item.id;
  r = await api('GET', '/console/api/stations?status=active');
  assert.ok(r.body.items.some((s) => s.id === id));
  r = await api('PATCH', `/console/api/stations/${id}`, { name: `PC ${run} B` });
  assert.equal(r.body.item.name, `PC ${run} B`);
  r = await api('POST', `/console/api/stations/${id}/revoke`);
  assert.equal(r.body.item.status, 'revoked');
  r = await api('GET', '/console/api/stations/key-requests?result=released');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.items));
});

test('team: add, self rules, deactivate, reset link, 2FA reset, delete', async () => {
  let r = await api('POST', '/console/api/team', { name: 'Op', email: `op-${run}@test.iinovon.local`, role: 'operator', temp_password: 'weak' });
  assert.equal(r.body.error.message, 'Use 12+ characters with upper and lower case, a number and a symbol');
  r = await api('POST', '/console/api/team', { name: 'Op', email: me.email, role: 'operator', temp_password: PW });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.message, 'Someone on the team already uses this email');
  r = await api('POST', '/console/api/team', { name: `Operator ${run}`, email: `op-${run}@test.iinovon.local`, role: 'operator', temp_password: PW });
  assert.equal(r.status, 201);
  assert.equal(r.body.item.must_change_password, true);
  const opId = r.body.item.id;

  assert.equal((await api('POST', `/console/api/team/${state.myId}/deactivate`)).status, 403);
  assert.equal((await api('DELETE', `/console/api/team/${state.myId}`)).status, 403);
  assert.equal((await api('PATCH', `/console/api/team/${state.myId}`, { role: 'operator' })).status, 403);
  assert.equal((await api('POST', `/console/api/team/${state.myId}/send-reset`)).status, 403);

  r = await api('GET', '/console/api/team?role=operator');
  assert.ok(r.body.items.every((s) => s.role === 'operator'));
  r = await api('PATCH', `/console/api/team/${opId}`, { name: `Operator ${run} B` });
  assert.equal(r.body.item.name, `Operator ${run} B`);
  r = await api('POST', `/console/api/team/${opId}/send-reset`);
  assert.equal(r.status, 200);
  const pr = await one("SELECT COUNT(*) AS n FROM password_reset WHERE realm = 'console' AND staff_id = ? AND used_at IS NULL", [opId]);
  assert.equal(pr.n, 1);
  r = await api('POST', `/console/api/team/${opId}/reset-2fa`);
  assert.equal(r.body.item.two_factor, false);
  r = await api('POST', `/console/api/team/${opId}/deactivate`);
  assert.equal(r.body.item.status, 'inactive');
  r = await api('POST', `/console/api/team/${opId}/send-reset`);
  assert.equal(r.status, 409);
  r = await api('POST', `/console/api/team/${opId}/activate`);
  assert.equal(r.body.item.status, 'active');
  r = await api('DELETE', `/console/api/team/${opId}`);
  assert.equal(r.body.ok, true);
});

test('overview aggregates', async () => {
  const r = await api('GET', '/console/api/overview');
  assert.equal(r.status, 200);
  for (const k of ['clients', 'tags', 'taps', 'open_alerts']) assert.equal(typeof r.body.kpis[k], 'number');
  for (const k of ['tags_today', 'tags_7d', 'set_aside_7d', 'stations_active']) assert.equal(typeof r.body.encoding[k], 'number');
  assert.ok(r.body.clients.some((c) => c.id === state.clientId));
});

test('overview/clients and clients: "at least" filters and sorts run on the server', async () => {
  let r = await api('GET', `/console/api/overview/clients?q=${state.code}&sort=open_alerts&dir=desc`);
  assert.equal(r.status, 200);
  assert.ok(r.body.items.some((c) => c.id === state.clientId && 'taps_7d' in c && 'admin_name' in c));
  r = await api('GET', `/console/api/overview/clients?q=${state.code}&open_alerts_min=1`);
  assert.ok(!r.body.items.some((c) => c.id === state.clientId)); // a new client has no alerts
  r = await api('GET', `/console/api/clients?q=${state.code}&users_min=1&sort=users&dir=desc`);
  assert.ok(r.body.items.some((c) => c.id === state.clientId)); // the invited client admin counts
  r = await api('GET', `/console/api/clients?q=${state.code}&tags_min=1`);
  assert.equal(r.body.total, 0);
  for (const sort of ['products', 'batches', 'tags', 'taps', 'open_alerts']) {
    assert.equal((await api('GET', `/console/api/clients?sort=${sort}&dir=asc&page_size=5`)).status, 200);
  }
});

test('audit: filters, list, csv export is logged', async () => {
  let r = await api('GET', '/console/api/audit/filters');
  assert.ok(r.body.people.some((p) => p.id === state.myId));
  assert.ok(r.body.actions.includes('Theme changed'));
  r = await api('GET', `/console/api/audit?staff_id=${state.myId}&action=${encodeURIComponent('Client onboarded')}`);
  assert.ok(r.body.total >= 1);
  assert.ok(r.body.items.every((a) => a.action === 'Client onboarded'));
  const csv = await api('GET', `/console/api/audit?format=csv&staff_id=${state.myId}`);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.text, /Theme changed/);
  r = await api('GET', `/console/api/audit?staff_id=${state.myId}&action=${encodeURIComponent('Exported audit trail')}`);
  assert.equal(r.body.total, 1);
});

test('delete client: typed-name confirm, then removed', async () => {
  let r = await api('DELETE', `/console/api/clients/${state.clientId}`, { confirm_name: 'wrong' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.field, 'confirm_name');
  r = await api('DELETE', `/console/api/clients/${state.clientId}`, { confirm_name: state.clientName });
  assert.equal(r.status, 200, r.text);
  assert.equal((await api('GET', `/console/api/clients/${state.clientId}`)).status, 404);
  const kept = await one('SELECT COUNT(*) AS n FROM audit WHERE client_id = ?', [state.clientId]);
  assert.ok(kept.n > 0);
});

test('requests without the CSRF header or a session are refused', async () => {
  const res = await fetch(`${base}/console/api/stations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
  const res2 = await fetch(`${base}/console/api/overview`);
  assert.equal(res2.status, 401);
  // Malformed input is a client error, never a 500.
  const res3 = await fetch(`${base}/console/api/overview`, { headers: { Cookie: 'other=%E0%A4%A; ts_console=%zz' } });
  assert.equal(res3.status, 401);
  const res4 = await fetch(`${base}/console/api/reset/%E0%A4%A`);
  assert.ok(res4.status >= 400 && res4.status < 500, String(res4.status));
});

test('industries: add, duplicate, edit, in use can’t be deleted, delete; client pause, backup switch, admin login edit', async () => {
  let r = await api('POST', '/console/api/industries', { name: '  ' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.field, 'name');
  r = await api('POST', '/console/api/industries', { name: `Industry ${run}`, description: 'QA' });
  assert.equal(r.status, 201, r.text);
  const id = r.body.item.id;
  r = await api('POST', '/console/api/industries', { name: `INDUSTRY ${run}` });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.field, 'name');
  r = await api('PATCH', `/console/api/industries/${id}`, { name: `Industry ${run} B`, description: '' });
  assert.equal(r.body.item.name, `Industry ${run} B`);
  assert.equal(r.body.item.description, null);
  assert.equal((await api('PATCH', '/console/api/industries/999999999', { name: 'x' })).status, 404);
  r = await api('GET', `/console/api/industries?q=${run}`);
  assert.equal(r.body.total, 1);

  // In use: a client in this industry blocks the delete.
  r = await api('POST', '/console/api/clients', {
    name: `Ind Brand ${run}`, code: letters(), industry_id: id, admin: { name: 'A', email: `ind-${run}@brand.test`, password: PW },
  });
  assert.equal(r.status, 201, r.text);
  const cid = r.body.item.id;
  assert.equal(r.body.item.industry_name, `Industry ${run} B`);
  r = await api('DELETE', `/console/api/industries/${id}`);
  assert.equal(r.status, 409);
  assert.match(r.body.error.message, /Move them to another industry/);
  r = await api('GET', `/console/api/clients?industry_id=${id}`);
  assert.deepEqual(r.body.items.map((c) => c.id), [cid]);

  r = await api('PATCH', `/console/api/clients/${cid}`, { status: 'paused', backup_allowed: true, industry_id: null });
  assert.equal(r.body.item.status, 'paused');
  assert.equal(r.body.item.backup_allowed, true);
  assert.equal(r.body.item.industry_id, null);
  assert.equal((await api('PATCH', `/console/api/clients/${cid}`, { status: 'gone' })).status, 400);
  r = await api('PATCH', `/console/api/clients/${cid}`, { status: 'active' });
  assert.equal(r.body.item.status, 'active');
  const edited = await one("SELECT detail FROM console_audit WHERE action = 'Client edited' AND target_id = ? ORDER BY id DESC LIMIT 1", [String(cid)]);
  assert.match(edited.detail, /Status: paused → active/);
  r = await api('GET', `/console/api/clients/${cid}`);
  const adminId = r.body.admins[0].id;
  r = await api('PATCH', `/console/api/clients/${cid}/admins/${adminId}`, { name: 'Renamed Admin', email: `ind2-${run}@brand.test` });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.item.email, `ind2-${run}@brand.test`);
  assert.equal((await api('PATCH', `/console/api/clients/${cid}/admins/${adminId}`, { email: 'nope' })).status, 400);

  r = await api('DELETE', `/console/api/clients/${cid}`, { confirm_name: `Ind Brand ${run}` });
  assert.equal(r.status, 200, r.text);
  r = await api('DELETE', `/console/api/industries/${id}`);
  assert.equal(r.status, 200, r.text);
  assert.ok(await one("SELECT id FROM console_audit WHERE action = 'Industry deleted' AND target_id = ?", [String(id)]));
});

test('stations: a revoked station can’t be edited; an unused one can be deleted', async () => {
  let r = await api('POST', '/console/api/stations', { name: `PC ${run} D`, location: 'QA desk' });
  assert.equal(r.status, 201);
  const id = r.body.item.id;
  r = await api('POST', `/console/api/stations/${id}/revoke`);
  assert.equal(r.body.item.status, 'revoked');
  r = await api('PATCH', `/console/api/stations/${id}`, { name: `PC ${run} E` });
  assert.equal(r.status, 409);
  r = await api('DELETE', `/console/api/stations/${id}`);
  assert.equal(r.status, 200, r.text);
  assert.equal((await api('DELETE', `/console/api/stations/${id}`)).status, 404);
  assert.ok(await one("SELECT id FROM console_audit WHERE action = 'Station deleted' AND target_id = ?", [String(id)]));
});

test('email settings: validation, and a failed test email comes back as a readable message', async () => {
  let r = await api('GET', '/console/api/settings/email');
  assert.equal(r.status, 200);
  assert.equal(r.body.item.password, undefined);
  r = await api('PUT', '/console/api/settings/email', { enabled: true, host: '', port: 0, security: 'x', from_email: 'bad' });
  assert.equal(r.status, 400);
  r = await api('POST', '/console/api/settings/email/test', { to: 'bad' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.field, 'to');
  r = await api('POST', '/console/api/settings/email/test', {
    to: `qa-${run}@example.test`, host: 'smtp.invalid.example.test', port: 587, security: 'starttls', from_email: `qa-${run}@example.test`,
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.ok, false);
  assert.match(r.body.error, /couldn’t find the mail server/i);
  assert.ok(await one("SELECT id FROM console_audit WHERE action = 'Test email failed' AND detail LIKE ?", [`%qa-${run}@example.test%`]));
});

test('backups: take one, download it, list with schedule, validation, delete', async () => {
  let r = await api('POST', '/console/api/backups', { note: `QA ${run}` });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.item.status, 'done');
  assert.equal(r.body.item.has_file, true);
  const id = r.body.item.id;
  const res = await api('GET', `/console/api/backups/${id}/download`, undefined, { raw: true });
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf[0], 0x1f);
  assert.equal(buf[1], 0x8b);
  r = await api('GET', '/console/api/backups?kind=manual');
  assert.ok(r.body.items.some((b) => b.id === id));
  assert.equal(typeof r.body.schedule.enabled, 'boolean');
  r = await api('PUT', '/console/api/backups/schedule', { enabled: true, frequency: 'hourly', weekday: 9, time_pk: '25:00', keep_last: 0 });
  assert.equal(r.status, 400);
  r = await api('DELETE', `/console/api/backups/${id}`);
  assert.equal(r.status, 200);
  assert.equal((await api('GET', `/console/api/backups/${id}/download`, undefined, { raw: true })).status, 404);
});

test('backups: copy folder is validated, gets a copy of each backup, and a failed copy is only a warning', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), `trutag-copy-${run}-`));
  let r = await api('GET', '/console/api/backups?page_size=1');
  const keep = r.body.schedule;
  const put = (copy_dir) => api('PUT', '/console/api/backups/schedule', {
    enabled: keep.enabled, frequency: keep.frequency, weekday: keep.weekday, time_pk: keep.time_pk, keep_last: keep.keep_last, copy_dir,
  });
  const ids = [];
  try {
    for (const badDir of ['backups/copies', 'C:', `${tmp}${path.sep}a${path.sep}..${path.sep}b`, `${tmp}/./x`, 42]) {
      r = await put(badDir);
      assert.equal(r.status, 400, `${badDir}: ${r.text}`);
      assert.equal(r.body.error.field, 'copy_dir');
    }
    const aFile = path.join(tmp, 'not-a-folder');
    await writeFile(aFile, 'x');
    r = await put(path.join(aFile, 'sub'));
    assert.equal(r.status, 400, r.text);
    assert.equal(r.body.error.field, 'copy_dir');
    assert.match(r.body.error.message, /can’t use that folder/);

    const dir = path.join(tmp, 'nested', 'TRUTAG');
    r = await put(`  ${dir}  `);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.schedule.copy_dir, dir);
    assert.deepEqual(await readdir(dir), [], 'the write test leaves nothing behind');
    assert.ok(await one("SELECT id FROM console_audit WHERE action = 'Backup schedule changed' AND detail LIKE ?", [`%copy to ${dir.replace(/[\\%_]/g, '\\$&')}%`]));

    r = await api('POST', '/console/api/backups', { note: `QA copy ${run}` });
    assert.equal(r.status, 201, r.text);
    ids.push(r.body.item.id);
    assert.equal(r.body.item.status, 'done');
    assert.equal(r.body.item.error, null);
    assert.deepEqual(await readdir(dir), [r.body.item.file_name]);

    // The folder turns into a file: the backup still succeeds on the server, with a warning on its row.
    await rm(path.join(tmp, 'nested'), { recursive: true, force: true });
    await writeFile(path.join(tmp, 'nested'), 'x');
    r = await api('POST', '/console/api/backups', { note: `QA copy fail ${run}` });
    assert.equal(r.status, 201, r.text);
    ids.push(r.body.item.id);
    assert.equal(r.body.item.status, 'done');
    assert.equal(r.body.item.has_file, true);
    assert.match(r.body.item.error, /Saved on the server, but not copied to/);

    r = await put('');
    assert.equal(r.status, 200, r.text);
    assert.equal(r.body.schedule.copy_dir, null);
  } finally {
    await put(keep.copy_dir ?? '');
    for (const id of ids) await api('DELETE', `/console/api/backups/${id}`);
    await rm(tmp, { recursive: true, force: true });
  }
});

test('profile: sign out other devices', async () => {
  const other = await fetch(`${base}/console/api/auth/sign-in`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'trutag' }, body: JSON.stringify({ email: me.email, password: PW }),
  });
  assert.equal(other.status, 200);
  const otherCookie = other.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  let r = await api('GET', '/console/api/me');
  assert.ok(r.body.other_sessions >= 1);
  r = await api('POST', '/console/api/me/sign-out-others');
  assert.equal(r.status, 200);
  const gone2 = await fetch(`${base}/console/api/me`, { headers: { Cookie: otherCookie } });
  assert.equal(gone2.status, 401);
  r = await api('GET', '/console/api/me/security');
  assert.ok(r.body.sign_ins.length >= 1);
});
