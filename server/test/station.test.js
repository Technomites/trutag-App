// Station API end to end: connect → sign-in → batches → run → next → keys → personalize a VirtualTag →
// saved → tap → verify → result (once) → link used → tampered → not genuine + alert. Port 4293.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { missingDeps, startServer, seedFixture, cleanupFixture, closePool, tapBody, api } from './station-public.app.js';

const skip = await missingDeps();
let srv, f, q;
const H = {};

before(async () => {
  if (skip) return;
  ({ q } = await import('../src/db.js'));
  f = await seedFixture({ quantity: 5 });
  srv = await startServer(4293);
  H.station = { 'x-station-token': f.stationToken };
});
after(async () => {
  if (skip) return;
  await srv?.close();
  await cleanupFixture(f);
  await closePool();
});

const call = (method, p, body, headers = {}) => api(srv.base, method, '/station/api' + p, { body, headers: { ...H.station, ...headers } });
const op = () => ({ authorization: `Bearer ${H.session}` });

test('station API', { skip: skip ? `skipped: ${skip}` : false }, async (t) => {
  const { VirtualTag, personalize } = await import('ntag424');

  await t.test('connect validation and revoked station', async () => {
    let r = await api(srv.base, 'POST', '/station/api/connect', { body: { token: '' } });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.message, 'Paste the token from the iinovon console');
    r = await api(srv.base, 'POST', '/station/api/connect', { body: { token: 'abc' } });
    assert.equal(r.body.error.message, 'That isn’t a station token. It starts with stn_');
    r = await api(srv.base, 'POST', '/station/api/connect', { body: { token: f.revokedToken } });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'station_revoked');
    r = await api(srv.base, 'GET', '/station/api/batches', { headers: { 'x-station-token': f.revokedToken } });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'station_revoked');
    r = await api(srv.base, 'POST', '/station/api/connect', { body: { token: f.stationToken } });
    assert.equal(r.status, 200);
    assert.equal(r.body.station.id, f.station_id);
  });

  await t.test('sign-in', async () => {
    let r = await call('POST', '/sign-in', { email: f.email, password: 'wrong-Password1!', code: '000000' });
    assert.equal(r.status, 401);
    assert.equal(r.body.error.message, 'That email and password don’t match.');
    r = await call('POST', '/sign-in', { email: f.email, password: f.password, code: '000000' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error.field, 'code');
    r = await call('GET', '/batches');
    assert.equal(r.status, 401);
    r = await call('POST', '/sign-in', { email: f.email, password: f.password, code: f.totpNow() });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.session_token);
    assert.equal(r.body.operator.email, f.email);
    H.session = r.body.session_token;
    const [s] = await q('SELECT failed_logins FROM staff WHERE id = ?', [f.staff_id]);
    assert.equal(s.failed_logins, 0);
    // A session from one station is useless at another station token.
    r = await api(srv.base, 'GET', '/station/api/batches', { headers: { 'x-station-token': f.revokedToken, ...op() } });
    assert.equal(r.status, 403);
  });

  let run, batch;
  await t.test('batches and run', async () => {
    let r = await call('GET', '/batches', undefined, op());
    assert.equal(r.status, 200);
    batch = r.body.items.find((b) => b.id === f.batch_id);
    assert.ok(batch);
    assert.equal(batch.left, 5);
    assert.equal(batch.next_serial, `${f.code}-000001`);
    assert.equal(batch.client_name, `Test ${f.code}`);
    r = await call('POST', '/runs', { batch_id: null }, op());
    assert.equal(r.body.error.message, 'Choose a batch');
    r = await call('POST', '/runs', { batch_id: f.batch_id, how_many: 9 }, op());
    assert.equal(r.status, 400);
    assert.equal(r.body.error.message, 'Enter 1 to 5, or leave it empty for all left');
    r = await call('POST', '/runs', { batch_id: f.batch_id, how_many: 3 }, op());
    assert.equal(r.status, 201);
    run = r.body.run;
    assert.equal(run.planned, 3);
    assert.equal(run.key_batch_code, f.kbCode);
  });

  let tag, url;
  await t.test('encode one tag', async () => {
    let r = await call('POST', `/runs/${run.id}/next`, {}, op());
    assert.equal(r.body.serial, `${f.code}-000001`);
    const serial = r.body.serial;
    tag = new VirtualTag();
    // Serial mismatch is refused and logged.
    r = await call('POST', `/runs/${run.id}/keys`, { serial: `${f.code}-000002`, uid: tag.uidHex }, op());
    assert.equal(r.status, 409);
    r = await call('POST', `/runs/${run.id}/keys`, { serial, uid: tag.uidHex }, op());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.keys.k0, /^[0-9a-f]{32}$/);
    assert.ok(r.body.sdm.base_url.endsWith(`/t/${f.kbCode}`));
    const keys = Object.fromEntries(Object.entries(r.body.keys).map(([k, v]) => [k, Buffer.from(v, 'hex')]));
    const out = await personalize({ transceive: (a) => tag.transceive(a), keys, baseUrl: r.body.sdm.base_url });
    assert.equal(out.uid, tag.uidHex);
    r = await call('POST', `/runs/${run.id}/result`, { serial, uid: tag.uidHex, outcome: 'saved', step: 6 }, op());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.run.saved, 1);
    assert.equal(r.body.run.next_serial, `${f.code}-000002`);
    const kr = await q('SELECT result FROM key_request WHERE run_id = ? ORDER BY id', [run.id]);
    assert.deepEqual(kr.map((x) => x.result), ['refused', 'released']);
    const [row] = await q('SELECT serial, station_id, encoded_by FROM tag WHERE uid = ?', [tag.uidHex]);
    assert.equal(row.serial, serial);
    assert.equal(row.station_id, f.station_id);
    // The same physical tag can't get keys again.
    r = await call('POST', `/runs/${run.id}/next`, {}, op());
    r = await call('POST', `/runs/${run.id}/keys`, { serial: r.body.serial, uid: tag.uidHex }, op());
    assert.equal(r.status, 409);
    assert.equal(r.body.error.message, 'This tag is already encoded.');
  });

  await t.test('set aside keeps the serial', async () => {
    let r = await call('POST', `/runs/${run.id}/next`, {}, op());
    const serial = r.body.serial;
    assert.equal(serial, `${f.code}-000002`);
    const bad = new VirtualTag({ notBlank: true });
    r = await call('POST', `/runs/${run.id}/result`, { serial, uid: bad.uidHex, outcome: 'set_aside', step: 1, reason: 'Tag is not blank' }, op());
    assert.equal(r.status, 200);
    assert.equal(r.body.run.set_aside, 1);
    assert.equal(r.body.run.next_serial, serial);
    r = await call('POST', `/runs/${run.id}/next`, {}, op());
    assert.equal(r.body.serial, serial);
  });

  await t.test('tap → verify → result once → link used → tampered', async () => {
    url = tag.tap();
    assert.ok(url.includes(`/t/${f.kbCode}?`), url);
    let r = await api(srv.base, 'POST', '/public/api/verify', { body: tapBody(url) });
    assert.equal(r.status, 200);
    const tok = r.body.view_token;
    r = await api(srv.base, 'GET', `/public/api/result/${tok}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.result, 'genuine');
    assert.equal(r.body.tag.serial, `${f.code}-000001`);
    assert.equal(r.body.tag.taps, 1);
    assert.equal(r.body.product.name, 'Test Shoe Rack');
    assert.equal(r.body.product.details.length, 2);
    assert.equal(r.body.client.name, `Test ${f.code}`);
    assert.ok(r.body.form_token);
    assert.equal(JSON.stringify(r.body).includes(`"id"`), false, 'no internal ids');
    r = await api(srv.base, 'GET', `/public/api/result/${tok}`);
    assert.equal(r.status, 410);
    assert.equal(r.body.error.code, 'tap_again');

    // Same URL again → link used + alert.
    r = await api(srv.base, 'POST', '/public/api/verify', { body: tapBody(url) });
    r = await api(srv.base, 'GET', `/public/api/result/${r.body.view_token}`);
    assert.equal(r.body.result, 'link_used');
    assert.equal(r.body.product, null);

    // Fresh tap with a tampered CMAC → not genuine + alert + email.
    const fresh = tapBody(tag.tap());
    fresh.cmac = (fresh.cmac[0] === '0' ? '1' : '0') + fresh.cmac.slice(1);
    r = await api(srv.base, 'POST', '/public/api/verify', { body: fresh });
    r = await api(srv.base, 'GET', `/public/api/result/${r.body.view_token}`);
    assert.equal(r.body.result, 'not_genuine');
    assert.equal(r.body.client, null);

    const alerts = await q('SELECT a.type, s.reason FROM alert a JOIN scan s ON s.id = a.scan_id WHERE a.client_id = ? ORDER BY a.id', [f.client_id]);
    assert.deepEqual(alerts.map((a) => a.type), ['link_used', 'not_genuine']);
    assert.equal(alerts[1].reason, 'signature failed');
    const mails = await q("SELECT id FROM email_outbox WHERE to_email = 'alerts@example.test' AND template = 'alert' AND created_at > NOW(3) - INTERVAL 1 MINUTE");
    assert.ok(mails.length >= 1);
    const [t1] = await q('SELECT taps, last_counter FROM tag WHERE uid = ?', [tag.uidHex]);
    assert.equal(t1.taps, 1);
  });

  await t.test('finish run', async () => {
    const r = await call('POST', `/runs/${run.id}/finish`, {}, op());
    assert.equal(r.status, 200);
    assert.equal(r.body.run.status, 'finished');
    assert.deepEqual(r.body.log.map((e) => e.outcome), ['saved', 'set_aside']);
    const a = await q("SELECT summary FROM audit WHERE client_id = ? AND action = 'Encoding run finished'", [f.client_id]);
    assert.equal(a.length, 1);
    const again = await call('POST', `/runs/${run.id}/next`, {}, op());
    assert.equal(again.status, 409);
  });

  await t.test('sign-out ends the session', async () => {
    let r = await call('POST', '/sign-out', {}, op());
    assert.equal(r.status, 200);
    r = await call('GET', '/batches', undefined, op());
    assert.equal(r.status, 401);
  });
});
