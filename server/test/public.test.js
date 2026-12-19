// Customer API: verify edge cases, result once, warranty + report validation, logo. Port 4294
// (station.test.js uses 4293; node --test runs files in parallel).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { missingDeps, startServer, seedFixture, cleanupFixture, closePool, tapBody, api } from './station-public.app.js';

const skip = await missingDeps();
let srv, f, q, vtag;

before(async () => {
  if (skip) return;
  ({ q } = await import('../src/db.js'));
  const { VirtualTag, personalize } = await import('ntag424');
  const { tagKeys } = await import('../src/lib/kms.js');
  f = await seedFixture({ quantity: 3, alertEmails: [] });
  // Encode one tag directly (no station).
  vtag = new VirtualTag();
  await personalize({ transceive: (a) => vtag.transceive(a), keys: await tagKeys(f.wrapped, vtag.uidHex), baseUrl: `http://localhost:3100/t/${f.kbCode}` });
  await q('INSERT INTO tag (client_id, batch_id, serial, uid) VALUES (?,?,?,?)', [f.client_id, f.batch_id, `${f.code}-000001`, vtag.uidHex]);
  // A tiny SVG logo.
  await q("UPDATE client SET logo_mime = 'image/svg+xml', logo_data = ? WHERE id = ?", [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), f.client_id]);
  srv = await startServer(4294);
});
after(async () => {
  if (skip) return;
  await srv?.close();
  await cleanupFixture(f);
  await closePool();
});

const P = (method, p, body) => api(srv.base, method, '/public/api' + p, { body });
async function tapAndView() {
  const r = await P('POST', '/verify', tapBody(vtag.tap()));
  return (await P('GET', `/result/${r.body.view_token}`)).body;
}

test('public API', { skip: skip ? `skipped: ${skip}` : false }, async (t) => {
  await t.test('verify: unknown key batch and damaged links are not genuine, never 4xx', async () => {
    for (const body of [
      { key_batch: 'NOPE99', picc: '0'.repeat(32), cmac: '0'.repeat(16) },
      { key_batch: f.kbCode, picc: 'zz', cmac: '1' },
      { key_batch: f.kbCode, picc: 'A'.repeat(32), cmac: 'B'.repeat(16) },
      {},
    ]) {
      const r = await P('POST', '/verify', body);
      assert.equal(r.status, 200);
      const v = await P('GET', `/result/${r.body.view_token}`);
      assert.equal(v.body.result, 'not_genuine');
      assert.equal(v.body.tag, null);
      assert.match(v.body.reference, /^[0-9A-Z]{4}-[0-9A-Z]{2}$/);
    }
    const reasons = (await q('SELECT reason FROM scan WHERE client_id = ? ORDER BY id', [f.client_id])).map((s) => s.reason);
    assert.deepEqual(reasons, ['link damaged', 'link damaged']);
  });

  await t.test('result: bad / unknown token → tap again', async () => {
    let r = await P('GET', '/result/short');
    assert.equal(r.status, 410);
    r = await P('GET', `/result/${'x'.repeat(43)}`);
    assert.equal(r.status, 410);
    assert.equal(r.body.error.code, 'tap_again');
  });

  await t.test('warranty', async () => {
    const res = await tapAndView();
    assert.equal(res.result, 'genuine');
    assert.equal(res.client.logo_url, `/public/api/logo/${f.client_id}`);
    const ft = res.form_token;
    let r = await P('POST', '/warranty', { form_token: ft, name: '', mobile: '', consent: true });
    assert.equal(r.status, 400);
    assert.deepEqual([r.body.error.field, r.body.error.message], ['name', 'Enter your name']);
    r = await P('POST', '/warranty', { form_token: ft, name: 'Ali', mobile: '', consent: true });
    assert.deepEqual([r.body.error.field, r.body.error.message], ['mobile', 'Enter your mobile number']);
    r = await P('POST', '/warranty', { form_token: ft, name: 'Ali', mobile: '+44 7700 900000', consent: true });
    assert.equal(r.body.error.field, 'mobile');
    r = await P('POST', '/warranty', { form_token: ft, name: 'Ali', mobile: '0300 1234567', consent: false });
    assert.equal(r.body.error.field, 'consent');
    r = await P('POST', '/warranty', { form_token: 'x'.repeat(43), name: 'Ali', mobile: '0300 1234567', consent: true });
    assert.equal(r.status, 410);
    r = await P('POST', '/warranty', { form_token: ft, name: 'Ali', mobile: '0300 1234567', city: 'Lahore', bought_on: '2026-12-01', consent: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const [w] = await q('SELECT mobile, city FROM warranty WHERE client_id = ?', [f.client_id]);
    assert.equal(w.mobile, '03001234567');
    // One per tag, even from a new tap.
    const res2 = await tapAndView();
    r = await P('POST', '/warranty', { form_token: res2.form_token, name: 'Sara', mobile: '0321-7654321', consent: true });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.message, 'This product already has a warranty registration.');
    const a = await q("SELECT actor_type FROM audit WHERE client_id = ? AND action = 'Warranty registered'", [f.client_id]);
    assert.deepEqual(a.map((x) => x.actor_type), ['customer']);
  });

  await t.test('warranty needs a genuine scan', async () => {
    const r1 = await P('POST', '/verify', { key_batch: f.kbCode, picc: 'A'.repeat(32), cmac: 'B'.repeat(16) });
    const v = await P('GET', `/result/${r1.body.view_token}`);
    const r = await P('POST', '/warranty', { form_token: v.body.form_token, name: 'Ali', mobile: '0300 1234567', consent: true });
    assert.equal(r.status, 410);
  });

  await t.test('report', async () => {
    let r = await P('POST', '/report', { reason: 'nonsense', where_found: 'Shop' });
    assert.deepEqual([r.body.error.field, r.body.error.message], ['reason', 'Choose what is wrong']);
    r = await P('POST', '/report', { reason: 'Something else', where_found: '' });
    assert.deepEqual([r.body.error.field, r.body.error.message], ['where_found', 'Tell us where you found it']);
    r = await P('POST', '/report', { reason: 'other', where_found: 'Market', mobile: '12' });
    assert.equal(r.body.error.field, 'mobile');
    r = await P('POST', '/report', { reason: 'other', where_found: 'Anarkali market' });
    assert.equal(r.status, 201);
    const res = await tapAndView();
    r = await P('POST', '/report', { form_token: res.form_token, reason: 'The product looks fake or damaged', where_found: 'Online', mobile: '0333 1112223' });
    assert.equal(r.status, 201);
    const rows = await q('SELECT reason, tag_id, mobile FROM report WHERE client_id = ?', [f.client_id]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].reason, 'The product looks fake or damaged');
    assert.ok(rows[0].tag_id);
    await q("DELETE FROM report WHERE client_id IS NULL AND where_found = 'Anarkali market'");
  });

  await t.test('void (blocked) tag: a fresh, correctly signed tap is not genuine and its counter is not taken', async () => {
    const before = await q('SELECT last_counter FROM tag WHERE uid = ?', [vtag.uidHex]);
    await q("UPDATE tag SET status = 'void' WHERE uid = ?", [vtag.uidHex]);
    try {
      const res = await tapAndView();
      assert.equal(res.result, 'not_genuine');
      assert.equal(res.product, null);
      const s = await q('SELECT reason FROM scan WHERE client_id = ? ORDER BY id DESC LIMIT 1', [f.client_id]);
      assert.equal(s[0].reason, 'tag void');
      assert.deepEqual(await q('SELECT last_counter FROM tag WHERE uid = ?', [vtag.uidHex]), before);
    } finally {
      await q("UPDATE tag SET status = 'active' WHERE uid = ?", [vtag.uidHex]);
    }
  });

  await t.test('logo', async () => {
    const r = await fetch(`${srv.base}/public/api/logo/${f.client_id}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/svg+xml');
    assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    assert.match(r.headers.get('cache-control'), /max-age=3600/);
    const n = await fetch(`${srv.base}/public/api/logo/999999999`);
    assert.equal(n.status, 404);
  });
});
