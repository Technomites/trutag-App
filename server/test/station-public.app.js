// TEMPORARY test harness: mounts only the station + public routers (index.js imports routers other
// agents are still writing). No side effects on import. Used by station.test.js and public.test.js.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const KMS_PATH = path.join(here, '..', 'src', 'lib', 'kms.js');

/** Reason to skip, or null when the dependencies written by other agents are present. */
export async function missingDeps() {
  if (!existsSync(KMS_PATH)) return 'server/src/lib/kms.js does not exist yet (another agent is writing it)';
  try {
    const n = await import('ntag424');
    for (const k of ['decryptPiccData', 'verifySunCmac', 'VirtualTag', 'personalize']) if (!n[k]) return `ntag424 has no export ${k} yet`;
    const kms = await import('../src/lib/kms.js');
    for (const k of ['createBatchRootKey', 'metaReadKey', 'tagKeys', 'fileReadKey']) if (!kms[k]) return `kms.js has no export ${k} yet`;
  } catch (e) {
    return `dependencies failed to load: ${e.message}`;
  }
  return null;
}

export async function startServer(port) {
  const { default: express } = await import('express');
  const { errorHandler } = await import('../src/lib/http.js');
  const { default: stationRoutes } = await import('../src/routes/station.js');
  const { default: publicRoutes } = await import('../src/routes/public.js');
  const app = express();
  app.set('trust proxy', 'loopback');
  app.use(express.json({ limit: '1mb' }));
  app.use('/station/api', stationRoutes);
  app.use('/public/api', publicRoutes);
  app.use((req, res) => res.status(404).json({ error: { code: 'not_found', message: 'We couldn’t find that.' } }));
  app.use(errorHandler);
  const server = await new Promise((resolve) => { const s = app.listen(port, '127.0.0.1', () => resolve(s)); });
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}

const rnd = (n) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');

/**
 * Seed a client (active, unique 4-letter code), settings, product + details, key batch, batch (qty),
 * an operator staff (password + TOTP) and an active + a revoked station.
 */
export async function seedFixture({ quantity = 5, alertEmails = ['alerts@example.test'] } = {}) {
  const { q } = await import('../src/db.js');
  const sec = await import('../src/lib/security.js');
  const { createBatchRootKey } = await import('../src/lib/kms.js');

  let code;
  for (;;) { code = 'Z' + rnd(3); if (!(await q('SELECT id FROM client WHERE code = ?', [code])).length) break; }
  const c = await q("INSERT INTO client (name, code, status, theme_color, support_whatsapp) VALUES (?,?, 'active', '#123456', '+923001234567')", [`Test ${code}`, code]);
  const client_id = c.insertId;
  await q('INSERT INTO client_settings (client_id, alert_emails, alert_each_not_genuine) VALUES (?,?,1)', [client_id, JSON.stringify(alertEmails)]);
  const p = await q('INSERT INTO product (client_id, name, sku) VALUES (?,?,?)', [client_id, 'Test Shoe Rack', `${code}-SR`]);
  await q('INSERT INTO product_detail (product_id, label, value, position) VALUES (?,?,?,0),(?,?,?,1)', [p.insertId, 'Material', 'Steel', p.insertId, 'Made in', 'Pakistan']);
  const kbCode = `${code}K${rnd(2)}`;
  const wrapped = await createBatchRootKey();
  const kb = await q("INSERT INTO key_batch (client_id, code, label_type, wrapped_root_key) VALUES (?,?, 'ntag424_plain', ?)", [client_id, kbCode, wrapped]);
  const b = await q('INSERT INTO batch (client_id, product_id, key_batch_id, code, quantity, serial_prefix, serial_from, serial_to, made_on) VALUES (?,?,?,?,?,?,?,?, CURDATE())',
    [client_id, p.insertId, kb.insertId, 'B001', quantity, code, 1, quantity]);

  const password = `Test-${rnd(6)}-pw1!`;
  const totp = sec.newTotpSecret();
  const email = `op-${rnd(8).toLowerCase()}@example.test`;
  const st = await q("INSERT INTO staff (name, email, role, status, password_hash, must_change_password, totp_secret_enc) VALUES (?,?, 'operator', 'active', ?, 0, ?)",
    ['Test Operator', email, await sec.hashPassword(password), sec.encryptSecret(totp)]);

  const stationToken = sec.stationToken();
  const s = await q('INSERT INTO station (name, location, token_hash, token_hint) VALUES (?,?,?,?)', [`Bench ${code}`, 'Test lab', sec.sha256(stationToken), stationToken.slice(0, 8)]);
  const revokedToken = sec.stationToken();
  const rs = await q("INSERT INTO station (name, location, token_hash, token_hint, status, revoked_at) VALUES (?,?,?,?, 'revoked', NOW(3))", [`Old ${code}`, 'Test lab', sec.sha256(revokedToken), revokedToken.slice(0, 8)]);

  const totpNow = () => sec.totpAt(totp, Math.floor(Date.now() / 30000));
  return {
    client_id, code, product_id: p.insertId, key_batch_id: kb.insertId, kbCode, wrapped, batch_id: b.insertId,
    staff_id: st.insertId, email, password, totpNow, station_id: s.insertId, stationToken, revoked_station_id: rs.insertId, revokedToken,
  };
}

/** Remove everything a fixture created (dev database; root can delete audit rows). */
export async function cleanupFixture(f) {
  if (!f) return;
  const { q } = await import('../src/db.js');
  const cid = f.client_id;
  await q('DELETE FROM form_token WHERE client_id = ? OR scan_id IN (SELECT id FROM scan WHERE client_id = ?)', [cid, cid]);
  for (const t of ['alert', 'warranty', 'report', 'scan', 'audit']) await q(`DELETE FROM ${t} WHERE client_id = ?`, [cid]);
  await q('DELETE FROM encode_event WHERE run_id IN (SELECT id FROM encode_run WHERE client_id = ?)', [cid]);
  await q('DELETE FROM encode_run WHERE client_id = ?', [cid]);
  await q('DELETE FROM key_request WHERE client_id = ?', [cid]);
  await q('DELETE FROM tag WHERE client_id = ?', [cid]);
  await q('DELETE FROM batch WHERE client_id = ?', [cid]);
  await q('DELETE FROM key_batch WHERE client_id = ?', [cid]);
  await q('DELETE FROM product WHERE client_id = ?', [cid]);
  await q('DELETE FROM client WHERE id = ?', [cid]);
  await q('DELETE FROM session WHERE staff_id = ?', [f.staff_id]);
  await q('DELETE FROM sign_in_event WHERE staff_id = ? OR email = ?', [f.staff_id, f.email]);
  await q('DELETE FROM staff WHERE id = ?', [f.staff_id]);
  await q('DELETE FROM station WHERE id IN (?, ?)', [f.station_id, f.revoked_station_id]);
  await q("DELETE FROM email_outbox WHERE to_email LIKE '%@example.test'");
}

export async function closePool() {
  const { pool } = await import('../src/db.js');
  await pool.end();
}

/** Split a tap URL into the POST /verify body. */
export function tapBody(url) {
  const u = new URL(url);
  return { key_batch: u.pathname.split('/').pop(), picc: u.searchParams.get('picc'), cmac: u.searchParams.get('cmac') };
}

export async function api(base, method, p, { body, headers = {} } = {}) {
  const res = await fetch(base + p, {
    method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
