// Client dashboard API: tenant isolation, permissions, product → batch serials, last-admin and own-role rules,
// users created with a password by an admin, legacy invitation accept, forgot/reset.
// Runs its own small server on port 4292 that mounts only the client realm (other routers may not exist yet).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { pool, q, one } from '../src/db.js';
import { errorHandler, csrfGuard } from '../src/lib/http.js';
import { authRouter } from '../src/lib/authflow.js';
import { hashPassword, encryptSecret, newTotpSecret, totpAt } from '../src/lib/security.js';
import { createBuiltinRoles } from '../src/lib/permissions.js';
import clientRoutes from '../src/routes/client.js';
import clientAuthRoutes from '../src/routes/clientAuth.js';

const PORT = 4292;
const BASE = `http://127.0.0.1:${PORT}`;
const RUN = crypto.randomBytes(4).toString('hex');
const PW = 'Str0ng!Passw0rd#1';
let server;

const S = {}; // seeded ids, emails, secrets

function startServer() {
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', csrfGuard);
  app.use('/api/auth', authRouter('client'));
  app.use('/api/auth', clientAuthRoutes);
  app.use('/api', clientRoutes);
  app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: 'We couldn’t find that.' } }));
  app.use(errorHandler);
  return new Promise((resolve) => { const s = app.listen(PORT, '127.0.0.1', () => resolve(s)); });
}

/** Tiny cookie jar per "browser". */
function browser() {
  const jar = {};
  return {
    jar,
    async call(method, path, body) {
      const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      if (method !== 'GET') headers['X-Requested-With'] = 'trutag';
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        const k = pair.slice(0, i), v = pair.slice(i + 1);
        if (!v || /Expires=Thu, 01 Jan 1970/i.test(c)) delete jar[k]; else jar[k] = v;
      }
      const type = res.headers.get('content-type') || '';
      const data = type.includes('json') ? await res.json() : await res.text();
      return { status: res.status, data, headers: res.headers };
    },
  };
}

const nowCode = (secret) => totpAt(secret, Math.floor(Date.now() / 30000));

async function signIn(b, email, secret) {
  const r = await b.call('POST', '/api/auth/sign-in', { email, password: PW });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  if (r.data.next === 'code') {
    const c = await b.call('POST', '/api/auth/code', { code: nowCode(secret) });
    assert.equal(c.status, 200, JSON.stringify(c.data));
    assert.equal(c.data.next, 'done');
  } else {
    assert.equal(r.data.next, 'done');
  }
  assert.ok(b.jar.ts_client, 'session cookie set');
}

async function uniqueCode() {
  for (;;) {
    const code = Array.from(crypto.randomBytes(4), (x) => String.fromCharCode(65 + (x % 26))).join('');
    if (!(await one('SELECT id FROM client WHERE code = ?', [code]))) return code;
  }
}

async function seedClient(name) {
  const r = await q('INSERT INTO client (name, code) VALUES (?, ?)', [name, await uniqueCode()]);
  await q('INSERT INTO client_settings (client_id) VALUES (?)', [r.insertId]);
  const roles = await createBuiltinRoles(q, r.insertId);
  return { id: r.insertId, roles };
}

async function seedUser(clientId, roleId, label, { totp = false, status = 'active' } = {}) {
  const email = `${label}.${RUN}@example.test`;
  const secret = totp ? newTotpSecret() : null;
  const r = await q(
    'INSERT INTO user (client_id, name, email, role_id, status, password_hash, totp_secret_enc) VALUES (?,?,?,?,?,?,?)',
    [clientId, `${label} ${RUN}`, email, roleId, status, await hashPassword(PW), secret ? encryptSecret(secret) : null]);
  return { id: r.insertId, email, secret, name: `${label} ${RUN}` };
}

async function lastLink(email, kind) {
  const m = await one('SELECT text FROM email_outbox WHERE to_email = ? AND template = ? ORDER BY id DESC LIMIT 1', [email, kind]);
  const path = kind === 'invite' ? '/invite/' : '/reset/';
  const hit = new RegExp(`${path}([A-Za-z0-9_-]+)`).exec(m?.text ?? '');
  return hit?.[1];
}

before(async () => {
  const kms = await import('../src/lib/kms.js').catch(() => null);
  const A = await seedClient(`Test Brand A ${RUN}`);
  const B = await seedClient(`Test Brand B ${RUN}`);
  S.A = A; S.B = B;
  const wrapped = kms?.createBatchRootKey ? await kms.createBatchRootKey() : 'v1.dummy.dummy.dummy';
  const kb = await q('INSERT INTO key_batch (client_id, code, label_type, capacity, wrapped_root_key) VALUES (?,?,?,?,?)',
    [A.id, `K${RUN.toUpperCase()}`.slice(0, 12), 'ntag424_plain', 40, wrapped]);
  S.kbId = kb.insertId;
  S.admin = await seedUser(A.id, A.roles['Client admin'], 'admin', { totp: true });
  S.reader = await seedUser(A.id, A.roles['Read-only'], 'reader');
  S.manager = await seedUser(A.id, A.roles.Manager, 'manager');
  S.otherAdmin = await seedUser(B.id, B.roles['Client admin'], 'badmin', { totp: true });
  const pb = await q('INSERT INTO product (client_id, name, sku) VALUES (?,?,?)', [B.id, 'Other brand product', `B-${RUN}`]);
  S.productB = pb.insertId;
  server = await startServer();
  S.adminB = browser();
  await signIn(S.adminB, S.admin.email, S.admin.secret);
});

/** Removes a seeded test client and everything under it, the same way the console's Delete client does.
 *  Audit rows are append-only and are kept. */
async function removeClient(id) {
  if (!id) return;
  const users = 'SELECT id FROM user WHERE client_id = ?';
  await q('DELETE FROM session WHERE client_id = ?', [id]);
  await q(`DELETE FROM session WHERE user_id IN (${users})`, [id]);
  await q(`DELETE FROM auth_pending WHERE realm = 'client' AND user_id IN (${users})`, [id]);
  await q(`DELETE FROM password_reset WHERE realm = 'client' AND user_id IN (${users})`, [id]);
  await q(`DELETE FROM sign_in_event WHERE realm = 'client' AND user_id IN (${users})`, [id]);
  for (const t of ['alert', 'form_token', 'report', 'warranty', 'scan', 'key_request']) await q(`DELETE FROM ${t} WHERE client_id = ?`, [id]);
  await q('DELETE FROM encode_event WHERE run_id IN (SELECT id FROM encode_run WHERE client_id = ?)', [id]);
  for (const t of ['encode_run', 'tag', 'batch', 'key_batch', 'product', 'product_category', 'user', 'role']) await q(`DELETE FROM ${t} WHERE client_id = ?`, [id]);
  await q('DELETE FROM backup WHERE client_id = ?', [id]);
  await q('DELETE FROM client WHERE id = ?', [id]);
}

after(async () => {
  await new Promise((r) => server?.close(r));
  try {
    await removeClient(S.A?.id);
    await removeClient(S.B?.id);
    await q('DELETE FROM email_outbox WHERE to_email LIKE ?', [`%.${RUN}@example.test`]);
  } finally {
    await pool.end();
  }
});

test('GET /me returns the profile, permissions and client', async () => {
  const r = await S.adminB.call('GET', '/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.data.email, S.admin.email);
  assert.equal(r.data.role.name, 'Client admin');
  assert.equal(r.data.two_factor, true);
  assert.equal(r.data.staff_access, null);
  assert.ok(r.data.permissions.key_batches.includes('create'));
  assert.equal(r.data.client.id, S.A.id);
});

test('no session → 401; missing CSRF header → 403', async () => {
  const anon = browser();
  assert.equal((await anon.call('GET', '/api/products')).status, 401);
  const res = await fetch(`${BASE}/api/products`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `ts_client=${S.adminB.jar.ts_client}` }, body: '{}' });
  assert.equal(res.status, 403);
});

test('tenant isolation: another client’s product is 404', async () => {
  const b = S.adminB;
  assert.equal((await b.call('GET', `/api/products/${S.productB}`)).status, 404);
  assert.equal((await b.call('PATCH', `/api/products/${S.productB}`, { name: 'Hacked' })).status, 404);
  assert.equal((await b.call('DELETE', `/api/products/${S.productB}`)).status, 404);
  const list = await b.call('GET', '/api/products?page_size=200');
  assert.ok(!list.data.items.some((p) => p.id === S.productB));
  const still = await one('SELECT name FROM product WHERE id = ?', [S.productB]);
  assert.equal(still.name, 'Other brand product');
});

test('permissions: Read-only gets 403 on POST /products and a blocked audit row', async () => {
  const b = browser();
  await signIn(b, S.reader.email);
  assert.equal((await b.call('GET', '/api/products')).status, 200);
  const r = await b.call('POST', '/api/products', { name: 'Nope', sku: `NOPE-${RUN}` });
  assert.equal(r.status, 403);
  assert.equal(r.data.error.code, 'no_access');
  const row = await one("SELECT * FROM audit WHERE client_id = ? AND actor_id = ? AND result = 'blocked' AND module = 'products' ORDER BY id DESC LIMIT 1", [S.A.id, S.reader.id]);
  assert.ok(row, 'blocked audit row written');
  assert.equal((await b.call('GET', '/api/users')).status, 403);
  const na = await b.call('POST', '/api/no-access', { module: 'key_batches' });
  assert.equal(na.status, 200);
  assert.ok(await one("SELECT id FROM audit WHERE client_id = ? AND actor_id = ? AND module = 'key_batches' AND result = 'blocked'", [S.A.id, S.reader.id]));
});

test('products: validation, unique SKU, duplicate, delete rules; batches: serial ranges and capacity', async () => {
  const b = S.adminB;
  let r = await b.call('POST', '/api/products', { name: '', sku: '' });
  assert.equal(r.status, 400);
  assert.deepEqual([r.data.error.field, r.data.error.message], ['name', 'Enter the product name']);
  r = await b.call('POST', '/api/products', { name: 'Shoe rack', sku: '' });
  assert.equal(r.data.error.message, 'Enter the SKU');
  const sku = `SR-${RUN}`;
  r = await b.call('POST', '/api/products', { name: 'Shoe rack', sku, details: [{ label: 'Material', value: 'Steel' }, { label: '', value: 'x' }] });
  assert.equal(r.status, 400);
  assert.equal(r.data.error.field, 'details');
  r = await b.call('POST', '/api/products', { name: 'Shoe rack', sku, details: [{ label: 'Material', value: 'Steel' }, { label: '', value: '' }] });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const product = r.data.item;
  assert.deepEqual(product.details, [{ label: 'Material', value: 'Steel' }]);
  r = await b.call('POST', '/api/products', { name: 'Other', sku });
  assert.equal(r.status, 409);
  assert.equal(r.data.error.message, 'Another product already uses this SKU');

  r = await b.call('POST', '/api/batches', { product_id: product.id, code: '', quantity: '', serial_prefix: '', made_on: '' });
  assert.equal(r.data.error.message, 'Enter a batch code');
  r = await b.call('POST', '/api/batches', { product_id: product.id, code: 'B1', quantity: '', serial_prefix: 'X', made_on: '2026-12-12' });
  assert.equal(r.data.error.message, 'Enter a quantity');
  r = await b.call('POST', '/api/batches', { product_id: product.id, code: 'B1', quantity: 5, serial_prefix: '', made_on: '2026-12-12' });
  assert.equal(r.data.error.message, 'Enter a prefix');
  r = await b.call('POST', '/api/batches', { product_id: product.id, code: 'B1', quantity: 5, serial_prefix: 'X', made_on: '' });
  assert.equal(r.data.error.message, 'Choose a date');

  const prefix = `P${RUN.slice(0, 5).toUpperCase()}`;
  r = await b.call('POST', '/api/batches', { product_id: product.id, key_batch_id: S.kbId, code: 'B001', quantity: 10, serial_prefix: prefix, made_on: '2026-12-12' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.item.serial_from, 1);
  assert.equal(r.data.item.serial_to, 10);
  assert.equal(r.data.item.first_serial, `${prefix}-000001`);
  assert.equal(r.data.item.made_on, '2026-12-12');
  r = await b.call('POST', '/api/batches', { product_id: product.id, key_batch_id: S.kbId, code: 'B002', quantity: 25, serial_prefix: prefix.toLowerCase(), made_on: '2026-12-13' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const b2 = r.data.item;
  assert.deepEqual([b2.serial_from, b2.serial_to, b2.last_serial], [11, 35, `${prefix}-000035`]);
  r = await b.call('POST', '/api/batches', { product_id: product.id, key_batch_id: S.kbId, code: 'B001', quantity: 1, serial_prefix: prefix, made_on: '2026-12-13' });
  assert.equal(r.status, 409);
  // Capacity 40, used 35.
  r = await b.call('POST', '/api/batches', { product_id: product.id, key_batch_id: S.kbId, code: 'B003', quantity: 6, serial_prefix: prefix, made_on: '2026-12-13' });
  assert.equal(r.status, 400);
  assert.equal(r.data.error.field, 'quantity');
  assert.equal((await one('SELECT used FROM key_batch WHERE id = ?', [S.kbId])).used, 35);
  // Someone else's product can't get a batch.
  r = await b.call('POST', '/api/batches', { product_id: S.productB, key_batch_id: S.kbId, code: 'B009', quantity: 1, serial_prefix: prefix, made_on: '2026-12-13' });
  assert.equal(r.status, 400);

  r = await b.call('DELETE', `/api/products/${product.id}`);
  assert.equal(r.status, 409);
  assert.equal(r.data.error.message, 'This product has batches or tags, so it can’t be deleted.');

  r = await b.call('POST', `/api/products/${product.id}/duplicate`);
  assert.equal(r.status, 201);
  assert.equal(r.data.item.sku, `${sku}-COPY`);
  assert.equal(r.data.item.name, 'Shoe rack (copy)');
  assert.deepEqual(r.data.item.details, [{ label: 'Material', value: 'Steel' }]);
  const r2 = await b.call('POST', `/api/products/${product.id}/duplicate`);
  assert.equal(r2.data.item.sku, `${sku}-COPY2`);
  assert.equal((await b.call('DELETE', `/api/products/${r2.data.item.id}`)).status, 200);

  // A tag in batch 1 blocks deleting it; batch 2 can go and gives capacity back.
  const b1 = await one('SELECT id FROM batch WHERE client_id = ? AND code = ?', [S.A.id, 'B001']);
  await q('INSERT INTO tag (client_id, batch_id, serial, uid) VALUES (?,?,?,?)', [S.A.id, b1.id, `${prefix}-000001`, crypto.randomBytes(7).toString('hex').toUpperCase()]);
  r = await b.call('DELETE', `/api/batches/${b1.id}`);
  assert.equal(r.status, 409);
  assert.equal(r.data.error.message, 'Tags in this batch are already encoded, so it can’t be deleted.');
  assert.equal((await b.call('DELETE', `/api/batches/${b2.id}`)).status, 200);
  assert.equal((await one('SELECT used FROM key_batch WHERE id = ?', [S.kbId])).used, 10);

  const tags = await b.call('GET', `/api/tags?batch_id=${b1.id}`);
  assert.equal(tags.data.total, 1);
  const tag = await b.call('GET', `/api/tags/${prefix}-000001`);
  assert.equal(tag.data.item.batch_code, 'B001');
  assert.equal((await b.call('POST', `/api/tags/${prefix}-000001/void`, {})).data.item.status, 'void');
  assert.equal((await b.call('POST', `/api/tags/${prefix}-000001/void`, {})).status, 409);

  const csv = await b.call('GET', '/api/products?format=csv');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.ok(await one("SELECT id FROM audit WHERE client_id = ? AND action = 'Exported' AND module = 'products'", [S.A.id]));

  const audit = await b.call('GET', '/api/audit?module=batches');
  assert.ok(audit.data.items.some((a) => a.action === 'Created' && a.record === 'B001' && a.changes.length));
});

test('last active Client admin can’t be suspended, deactivated, demoted or deleted', async () => {
  const m = browser();
  await signIn(m, S.manager.email);
  const id = S.admin.id;
  for (const [method, path, body] of [
    ['POST', `/api/users/${id}/suspend`, {}],
    ['POST', `/api/users/${id}/deactivate`, {}],
    ['PATCH', `/api/users/${id}`, { role_id: S.A.roles.Staff }],
    ['DELETE', `/api/users/${id}`, undefined],
  ]) {
    const r = await m.call(method, path, body);
    assert.equal(r.status, 409, `${method} ${path}`);
    assert.equal(r.data.error.message, 'There must be at least one active Client admin.');
  }
  // A Manager can't make someone a Client admin.
  const r = await m.call('PATCH', `/api/users/${S.reader.id}`, { role_id: S.A.roles['Client admin'] });
  assert.equal(r.status, 403);
  // Another client's user is invisible.
  assert.equal((await m.call('POST', `/api/users/${S.otherAdmin.id}/suspend`, {})).status, 404);
  assert.equal((await one('SELECT status FROM user WHERE id = ?', [S.admin.id])).status, 'active');
});

test('nobody can change their own role or add access to it', async () => {
  const a = S.adminB;
  let r = await a.call('PATCH', `/api/users/${S.admin.id}`, { role_id: S.A.roles.Manager });
  assert.equal(r.status, 403);
  assert.equal(r.data.error.code, 'blocked');
  r = await a.call('POST', `/api/users/${S.admin.id}/suspend`, {});
  assert.equal(r.status, 403);

  // A custom role that can edit roles, held by its own user.
  r = await a.call('POST', '/api/roles', { name: `Role keeper ${RUN}`, scope: 'all', permissions: { roles: ['edit'], users: ['view'] } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const role = r.data.item;
  assert.deepEqual(role.permissions.roles, ['view', 'edit']);
  assert.equal((await a.call('POST', '/api/roles', { name: role.name })).status, 409);
  const keeper = await seedUser(S.A.id, role.id, 'keeper');
  const k = browser();
  await signIn(k, keeper.email);
  r = await k.call('PATCH', `/api/roles/${role.id}`, { permissions: { ...role.permissions, products: ['view', 'delete'] } });
  assert.equal(r.status, 403);
  assert.equal(r.data.error.code, 'blocked');
  const row = await one("SELECT * FROM audit WHERE client_id = ? AND actor_id = ? AND module = 'roles' AND result = 'blocked' ORDER BY id DESC LIMIT 1", [S.A.id, keeper.id]);
  assert.ok(row);
  assert.match(row.summary, /own role/);
  // Removing access from your own role is allowed.
  r = await k.call('PATCH', `/api/roles/${role.id}`, { permissions: { roles: ['view', 'edit'] } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.affected_users, 1);
  // The admin can add it; the locked role can't be edited; a role with people can't be deleted.
  r = await a.call('PATCH', `/api/roles/${role.id}`, { permissions: { roles: ['view', 'edit'], products: ['view'] } });
  assert.equal(r.status, 200);
  assert.equal((await a.call('PATCH', `/api/roles/${S.A.roles['Client admin']}`, { name: 'Boss' })).status, 403);
  assert.equal((await a.call('DELETE', `/api/roles/${S.A.roles.Staff}`)).status, 409);
  assert.equal((await a.call('DELETE', `/api/roles/${role.id}`)).status, 409);
});

test('admin creates a user with a password → active → signs in; legacy invitation link still accepts', async () => {
  const a = S.adminB;
  const email = `invitee.${RUN}@example.test`;
  let r = await a.call('POST', '/api/users', { name: 'Sana Malik', email, role_id: S.A.roles.Staff });
  assert.equal(r.status, 400);
  assert.equal(r.data.error.field, 'password');
  r = await a.call('POST', '/api/users', { name: 'Sana Malik', email, role_id: S.A.roles.Staff, password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.item.status, 'active');
  const uid = r.data.item.id;
  r = await a.call('POST', '/api/users', { name: 'Sana again', email, role_id: S.A.roles.Staff, password: PW });
  assert.equal(r.status, 409);
  assert.equal(r.data.error.message, 'This email already has an account. Open it from the Users list instead');

  // Password-only sign-in for client users.
  const p = browser();
  r = await p.call('POST', '/api/auth/sign-in', { email, password: PW });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.next, 'done');
  r = await p.call('GET', '/api/me');
  assert.equal(r.status, 200);
  assert.equal(r.data.email, email);

  // Admin signs them out everywhere; their session stops working.
  assert.equal((await a.call('POST', `/api/users/${uid}/sign-out-all`, {})).status, 200);
  assert.equal((await p.call('GET', '/api/me')).status, 401);

  // An invitation sent before invitations were retired still works once.
  const token = crypto.randomBytes(24).toString('base64url');
  const legacyEmail = `legacy.${RUN}@example.test`;
  const ins = await q(
    "INSERT INTO user (client_id, name, email, role_id, status, invite_token_hash, invite_expires_at) VALUES (?,?,?,?, 'invited', ?, DATE_ADD(NOW(3), INTERVAL 1 DAY))",
    [S.A.id, `Legacy ${RUN}`, legacyEmail, S.A.roles.Staff, crypto.createHash('sha256').update(token).digest('hex')]);
  const l = browser();
  r = await l.call('GET', `/api/auth/invitation/${token}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { name: `Legacy ${RUN}`, email: legacyEmail, client_name: `Test Brand A ${RUN}` });
  r = await l.call('POST', `/api/auth/invitation/${token}/accept`, { password: 'short' });
  assert.equal(r.status, 400);
  r = await l.call('POST', `/api/auth/invitation/${token}/accept`, { password: PW });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.next, 'done');
  assert.equal((await one('SELECT status FROM user WHERE id = ?', [ins.insertId])).status, 'active');
  assert.equal((await l.call('GET', '/api/me')).status, 200);
  assert.equal((await l.call('GET', `/api/auth/invitation/${token}`)).status, 410);
});

test('product categories: CRUD, duplicate name, in use, move on delete, tenant isolation, permissions', async () => {
  const b = S.adminB;
  const otherCat = await q('INSERT INTO product_category (client_id, name) VALUES (?, ?)', [S.B.id, `ZZQA Other ${RUN}`]);

  let r = await b.call('POST', '/api/product-categories', { name: '  ' });
  assert.equal(r.status, 400);
  assert.deepEqual([r.data.error.field, r.data.error.message], ['name', 'Enter the category name']);
  r = await b.call('POST', '/api/product-categories', { name: 'x'.repeat(81) });
  assert.equal(r.data.error.message, 'Use up to 80 characters');
  r = await b.call('POST', '/api/product-categories', { name: 'ok', description: 'd'.repeat(256) });
  assert.equal(r.data.error.field, 'description');

  r = await b.call('POST', '/api/product-categories', { name: ` ZZQA Shoes ${RUN} `, description: 'Footwear' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const shoes = r.data.item;
  assert.equal(shoes.name, `ZZQA Shoes ${RUN}`);
  assert.equal(shoes.products, 0);
  assert.ok(await one("SELECT id FROM audit WHERE client_id = ? AND module = 'products' AND action = 'Created' AND record = ?", [S.A.id, shoes.name]));
  // Same name in another case → 409 on the name field.
  r = await b.call('POST', '/api/product-categories', { name: `zzqa shoes ${RUN}` });
  assert.equal(r.status, 409);
  assert.equal(r.data.error.field, 'name');
  const bags = (await b.call('POST', '/api/product-categories', { name: `ZZQA Bags ${RUN}` })).data.item;
  r = await b.call('PATCH', `/api/product-categories/${bags.id}`, { name: `ZZQA SHOES ${RUN}` });
  assert.equal(r.status, 409);
  r = await b.call('PATCH', `/api/product-categories/${bags.id}`, { name: `ZZQA Bags & belts ${RUN}`, description: 'Leather' });
  assert.equal(r.status, 200);
  assert.equal(r.data.item.description, 'Leather');

  // Products take a category_id from this client only, and return the name.
  r = await b.call('POST', '/api/products', { name: 'ZZQA Sneaker', sku: `ZZQA-SN-${RUN}`, category_id: shoes.id });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const sneaker = r.data.item;
  assert.deepEqual([sneaker.category_id, sneaker.category], [shoes.id, shoes.name]);
  r = await b.call('POST', '/api/products', { name: 'ZZQA Bad', sku: `ZZQA-BAD-${RUN}`, category_id: otherCat.insertId });
  assert.equal(r.status, 400);
  assert.equal(r.data.error.field, 'category_id');
  r = await b.call('PATCH', `/api/products/${sneaker.id}`, { category_id: otherCat.insertId });
  assert.equal(r.status, 400);
  assert.equal((await one('SELECT category_id FROM product WHERE id = ?', [sneaker.id])).category_id, shoes.id);
  r = await b.call('PATCH', `/api/products/${sneaker.id}`, { category_id: 'abc' });
  assert.equal(r.status, 400);
  // Another client's category is invisible.
  assert.equal((await b.call('GET', `/api/product-categories/${otherCat.insertId}`)).status, 404);
  assert.equal((await b.call('PATCH', `/api/product-categories/${otherCat.insertId}`, { name: 'Hacked' })).status, 404);
  assert.equal((await b.call('DELETE', `/api/product-categories/${otherCat.insertId}`)).status, 404);
  assert.equal((await b.call('DELETE', `/api/product-categories/${shoes.id}?move_to=${otherCat.insertId}`)).status, 400);

  // Duplicate keeps the category; the list filters and counts by category.
  r = await b.call('POST', `/api/products/${sneaker.id}/duplicate`);
  assert.equal(r.data.item.category_id, shoes.id);
  const copy = r.data.item;
  r = await b.call('GET', `/api/products?category_id=${shoes.id}`);
  assert.deepEqual(r.data.items.map((p) => p.id).sort(), [sneaker.id, copy.id].sort());
  assert.ok(r.data.categories.some((c) => c.id === shoes.id));
  r = await b.call('GET', `/api/product-categories?q=${encodeURIComponent(`ZZQA Shoes ${RUN}`)}`);
  assert.equal(r.data.total, 1);
  assert.equal(r.data.items[0].products, 2);
  r = await b.call('GET', '/api/product-categories?sort=products&dir=desc&page_size=500');
  assert.ok(!r.data.items.some((c) => c.id === otherCat.insertId));
  r = await b.call('GET', '/api/product-categories?format=csv');
  assert.equal(r.status, 200);
  assert.ok(String(r.data).includes(`ZZQA Shoes ${RUN}`));

  // In use → 409 with the count; move_to moves the products and deletes in one step.
  r = await b.call('DELETE', `/api/product-categories/${shoes.id}`);
  assert.equal(r.status, 409);
  assert.equal(r.data.error.message, '2 products use this category. Move them to another category first.');
  assert.equal((await b.call('DELETE', `/api/product-categories/${shoes.id}?move_to=${shoes.id}`)).status, 400);
  r = await b.call('DELETE', `/api/product-categories/${shoes.id}?move_to=${bags.id}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.moved, 2);
  assert.equal((await b.call('GET', `/api/products/${sneaker.id}`)).data.item.category, `ZZQA Bags & belts ${RUN}`);
  r = await b.call('PATCH', `/api/products/${copy.id}`, { category_id: null });
  assert.equal(r.data.item.category_id, null);
  r = await b.call('DELETE', `/api/product-categories/${bags.id}?move_to=none`);
  assert.equal(r.data.moved, 1);
  assert.equal((await b.call('GET', `/api/products/${sneaker.id}`)).data.item.category_id, null);
  assert.equal((await b.call('GET', `/api/product-categories/${bags.id}`)).status, 404);

  // Read-only: can list, can't create, edit or delete (blocked audit rows).
  const keep = (await b.call('POST', '/api/product-categories', { name: `ZZQA Keep ${RUN}` })).data.item;
  const reader = browser();
  await signIn(reader, S.reader.email);
  assert.equal((await reader.call('GET', '/api/product-categories')).status, 200);
  assert.equal((await reader.call('POST', '/api/product-categories', { name: `ZZQA No ${RUN}` })).status, 403);
  assert.equal((await reader.call('PATCH', `/api/product-categories/${keep.id}`, { name: 'Nope' })).status, 403);
  assert.equal((await reader.call('DELETE', `/api/product-categories/${keep.id}`)).status, 403);
  assert.equal((await one('SELECT name FROM product_category WHERE id = ?', [keep.id])).name, `ZZQA Keep ${RUN}`);
  assert.equal((await b.call('DELETE', `/api/product-categories/${keep.id}`)).status, 200);
  for (const id of [sneaker.id, copy.id]) assert.equal((await b.call('DELETE', `/api/products/${id}`)).status, 200);
});

test('smoke: users, roles, audit, profile and edit endpoints', async () => {
  const a = S.adminB;
  let r = await a.call('GET', '/api/users?status=active&two_factor=off');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.items.every((u) => u.status === 'active' && !u.two_factor));
  r = await a.call('GET', `/api/users/${S.manager.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(Array.isArray(r.data.sign_ins) && r.data.sign_ins.length > 0);
  assert.equal(r.data.item.role.name, 'Manager');
  r = await a.call('PATCH', `/api/users/${S.manager.id}`, { phone: '+92 300 1234567' });
  assert.equal(r.data.item.phone, '+92 300 1234567');
  r = await a.call('POST', '/api/users/bulk', { action: 'sign-out-all', ids: [S.manager.id, S.otherAdmin.id] });
  assert.equal(r.status, 200);
  assert.equal(r.data.done, 1);
  assert.equal(r.data.skipped.length, 1);
  r = await a.call('POST', `/api/users/${S.manager.id}/suspend`, { reason: 'testing' });
  assert.equal(r.status, 200);
  r = await a.call('POST', `/api/users/${S.manager.id}/reactivate`, {});
  assert.equal(r.status, 200);
  r = await a.call('GET', '/api/users?format=csv');
  assert.equal(r.status, 200);
  r = await a.call('GET', '/api/roles');
  assert.ok(r.data.items.find((x) => x.locked).mine);
  r = await a.call('GET', '/api/audit?result=blocked');
  assert.ok(r.data.items.length > 0 && r.data.filters.actions.length > 0);
  const one1 = await a.call('GET', `/api/audit/${r.data.items[0].id}`);
  assert.equal(one1.data.item.id, r.data.items[0].id);
  assert.equal((await a.call('GET', '/api/audit?format=csv')).status, 200);
  r = await a.call('GET', '/api/batches');
  assert.ok(r.data.items.length && r.data.products.length && r.data.key_batches.length);
  const bt = r.data.items[0];
  r = await a.call('PATCH', `/api/batches/${bt.id}`, { code: 'B001X', made_on: '2026-12-14' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.item.made_on, '2026-12-14');
  r = await a.call('PATCH', `/api/products/${bt.product_id}`, { name: 'Shoe rack v2', details: [{ label: 'Made in', value: 'Pakistan' }] });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.item.details, [{ label: 'Made in', value: 'Pakistan' }]);
  r = await a.call('PATCH', '/api/me', { name: S.admin.name, phone: '+92 300 0000000' });
  assert.equal(r.status, 200);
  r = await a.call('POST', '/api/me/recovery-codes', {});
  assert.equal(r.data.recovery_codes.length, 10);
  r = await a.call('POST', '/api/me/2fa/move', {});
  assert.ok(r.data.qr_data_url.startsWith('data:image/png'));
  assert.equal((await a.call('POST', '/api/me/2fa/move/confirm', { code: '000000' })).status, 400);
  r = await a.call('POST', '/api/me/2fa/move/confirm', { code: nowCode(r.data.secret) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal((await a.call('GET', '/api/logo')).status, 404);
});

test('a Manager (users: edit/delete) can’t take over or remove a Client admin account', async () => {
  const m = browser();
  await signIn(m, S.manager.email);
  const target = `/api/users/${S.admin.id}`;
  let r = await m.call('PATCH', target, { password: `${PW}x` });
  assert.equal(r.status, 403, JSON.stringify(r.data));
  r = await m.call('PATCH', target, { email: `hijack.${RUN}@example.test` });
  assert.equal(r.status, 403, JSON.stringify(r.data));
  for (const action of ['force-reset', 'sign-out-all', 'suspend', 'deactivate']) {
    r = await m.call('POST', `${target}/${action}`, {});
    assert.ok([403, 409].includes(r.status), `${action}: ${r.status}`);
  }
  r = await m.call('DELETE', target, {});
  assert.ok([403, 409].includes(r.status), `delete: ${r.status}`);
  const u = await one('SELECT email, status, password_hash FROM user WHERE id = ?', [S.admin.id]);
  assert.equal(u.email, S.admin.email);
  assert.equal(u.status, 'active');
  assert.ok(u.password_hash);
  assert.ok((await one("SELECT COUNT(*) AS n FROM audit WHERE client_id = ? AND result = 'blocked' AND summary LIKE 'Tried this on a Client admin%'", [S.A.id])).n >= 1);
});

test('nobody but a Client admin grants more than they have; a bad field saves nothing; backups are admin-only', async () => {
  const a = S.adminB;
  const m = browser();
  await signIn(m, S.manager.email);
  // A role with access the Manager lacks (roles.edit) can't be given by them.
  let r = await a.call('POST', '/api/roles', { name: `Role editor ${RUN}`, permissions: { roles: ['edit'] } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const roleId = r.data.item.id;
  r = await m.call('PATCH', `/api/users/${S.reader.id}`, { role_id: roleId });
  assert.equal(r.status, 403);
  r = await m.call('POST', '/api/users', { name: 'Sneaky', email: `sneaky.${RUN}@example.test`, role_id: roleId, password: PW });
  assert.equal(r.status, 403);
  r = await m.call('GET', '/api/users?page_size=1');
  assert.equal(r.data.roles.find((x) => x.id === roleId).grantable, false);
  assert.equal(r.data.roles.find((x) => x.id === S.A.roles['Read-only']).grantable, true);
  assert.equal(r.data.roles.find((x) => x.id === S.A.roles['Client admin']).grantable, false);
  // A bad field changes nothing, even with a valid role change in the same request.
  r = await a.call('PATCH', `/api/users/${S.reader.id}`, { role_id: S.A.roles.Staff, name: '' });
  assert.equal(r.status, 400);
  assert.equal((await one('SELECT role_id FROM user WHERE id = ?', [S.reader.id])).role_id, S.A.roles['Read-only']);
  // Backups hold every module's data, so only a Client admin can list or take them.
  assert.equal((await m.call('GET', '/api/backup')).status, 403);
  assert.equal((await a.call('GET', '/api/backup')).status, 200);
  assert.equal((await a.call('DELETE', `/api/roles/${roleId}`)).status, 200);
});

test('forgot → reset link works once; weak or reused passwords rejected', async () => {
  const b = browser();
  const target = S.reader;
  let r = await b.call('POST', '/api/auth/forgot', { email: target.email });
  assert.equal(r.status, 202);
  r = await b.call('POST', '/api/auth/forgot', { email: `nobody.${RUN}@example.test` });
  assert.equal(r.status, 202);
  let token;
  for (let i = 0; i < 20 && !token; i++) { await new Promise((s) => setTimeout(s, 100)); token = await lastLink(target.email, 'reset'); }
  assert.ok(token, 'reset email sent');
  assert.equal((await b.call('GET', `/api/auth/reset/${token}`)).status, 200);
  r = await b.call('POST', '/api/auth/reset', { token, new_password: 'weak' });
  assert.equal(r.status, 400);
  r = await b.call('POST', '/api/auth/reset', { token, new_password: PW });
  assert.equal(r.status, 400);
  assert.equal(r.data.error.message, 'Choose a password you haven’t used here');
  r = await b.call('POST', '/api/auth/reset', { token, new_password: 'An0ther!Secret#9' });
  assert.equal(r.status, 200);
  r = await b.call('POST', '/api/auth/reset', { token, new_password: 'Third!Secret#99x' });
  assert.equal(r.status, 410);
  assert.equal(r.data.error.message, 'This link has expired or was already used.');
});

test('settings, overview, scans, alerts and key batches respond for the admin', async () => {
  const a = S.adminB;
  let r = await a.call('PATCH', '/api/settings', { session_hours: 5 });
  assert.equal(r.status, 400);
  r = await a.call('PATCH', '/api/settings', { alert_emails: ['bad'] });
  assert.equal(r.status, 400);
  r = await a.call('PATCH', '/api/settings', { session_hours: 24, alert_emails: ['ops@example.test'], show_tap_count: false });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.session_hours, 24);
  assert.equal(r.data.show_tap_count, false);
  assert.ok(r.data.branding.support_email);

  const tag = await one('SELECT id, serial FROM tag WHERE client_id = ? LIMIT 1', [S.A.id]);
  const s1 = await q("INSERT INTO scan (client_id, tag_id, counter, result, key_batch_code) VALUES (?,?,?, 'genuine', 'X')", [S.A.id, tag.id, 1]);
  const s2 = await q("INSERT INTO scan (client_id, counter, result, reason, key_batch_code) VALUES (?, 3, 'not_genuine', 'Link not made by a TRUTAG tag', 'X')", [S.A.id]);
  await q("INSERT INTO alert (client_id, scan_id, type) VALUES (?, ?, 'not_genuine')", [S.A.id, s2.insertId]);
  // Another client's scan must not show up.
  await q("INSERT INTO scan (client_id, counter, result, reason) VALUES (?, 1, 'not_genuine', 'other')", [S.B.id]);
  r = await a.call('GET', '/api/overview?period=7d');
  assert.equal(r.status, 200);
  assert.equal(r.data.kpis.taps, 2);
  assert.equal(r.data.needs_a_look.count, 1);
  assert.match(r.data.needs_a_look.summary, /One tap used a link that no TRUTAG tag made/);
  assert.equal(r.data.live.length, 2);
  r = await a.call('GET', '/api/scans?result=genuine');
  assert.equal(r.data.total, 1);
  assert.equal(r.data.items[0].id, s1.insertId);
  assert.equal(r.data.items[0].serial, tag.serial);
  r = await a.call('GET', `/api/tags/${tag.serial}/taps`);
  assert.equal(r.data.total, 1);
  r = await a.call('GET', '/api/alerts');
  assert.equal(r.data.items.length, 1);
  r = await a.call('POST', '/api/alerts/check', { ids: [r.data.items[0].id] });
  assert.equal(r.data.checked, 1);
  r = await a.call('GET', '/api/alerts?status=checked');
  assert.equal(r.data.items[0].checked_by_name, S.admin.name);

  r = await a.call('POST', '/api/key-batches', { code: 'a b', label_type: 'ntag424_plain' });
  assert.equal(r.data.error.message, 'Use 2–12 letters or digits, no spaces');
  r = await a.call('POST', '/api/key-batches', { code: '', label_type: 'ntag424_plain' });
  assert.equal(r.data.error.message, 'Enter a key batch code');
  const code = `N${RUN.toUpperCase()}`.slice(0, 12);
  r = await a.call('POST', '/api/key-batches', { code: code.toLowerCase(), label_type: 'ntag424_tagtamper' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.item.code, code);
  assert.equal(r.data.item.capacity, 10000);
  assert.ok(!('wrapped_root_key' in r.data.item));
  assert.equal((await a.call('POST', '/api/key-batches', { code, label_type: 'ntag424_plain' })).status, 409);
  r = await a.call('GET', '/api/key-batches');
  assert.ok(r.data.items.every((k) => !('wrapped_root_key' in k)));

  r = await a.call('GET', '/api/me/sessions');
  assert.ok(r.data.items.some((s) => s.current));
  assert.ok(Array.isArray(r.data.sign_ins) && Array.isArray(r.data.password_changes));
  r = await a.call('POST', '/api/me/password', { current_password: 'Wrong!Passw0rd#1', new_password: 'Brand!New#Pass99' });
  assert.equal(r.data.error.message, 'That isn’t your current password');
});
