'use strict';
// node --test station/test  — full fake runs of the station engine against a mocked API,
// the real SimulatedReader and the real VirtualTag from packages/ntag424.

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Engine, sdmBaseUrl } = require('../src/engine');
const { ApiError, normalizeBaseUrl, StationApi } = require('../src/api');
const { ReaderManager } = require('../src/reader');
const { SimulatedReader, SIM_ID } = require('../src/reader/simulated');

const loadNtag = () => import('ntag424');

function mockApi({ planned = 4 } = {}) {
  const calls = [];
  let reserved = null;
  let n = 1;
  const issued = new Map();
  const run = { id: 7, batch_id: 3, client_name: 'iinovon', batch_code: 'B002', product_name: 'Shoe Rack', key_batch_code: 'IIN01', planned, saved: 0, set_aside: 0, left: planned, next_serial: 'IIN-000001', serial_from: 'IIN-000001', serial_to: `IIN-${String(planned).padStart(6, '0')}` };
  const a = {
    calls,
    run,
    offline: false,
    stationToken: 'stn_x',
    session: null,
    setStationToken(t) { this.stationToken = t; },
    setSession(s) { this.session = s; },
    setBaseUrl() {},
    guard(name) {
      calls.push(name);
      if (this.offline) throw new ApiError({ code: 'offline', message: 'offline' });
    },
    async connect(token) { this.guard('connect'); if (token === 'stn_revokedrevokedrevoked1') throw new ApiError({ status: 403, code: 'station_revoked', message: 'revoked' }); return { station: { id: 1, name: 'Office PC', location: 'Lahore' } }; },
    async signIn(b) { this.guard('signIn'); if (b.code === '000000') throw new ApiError({ status: 400, code: 'validation', field: 'code', message: 'That code didn’t work. Codes change every 30 seconds, so use the newest one.' }); return { session_token: 'sess', operator: { id: 2, name: 'Ali', email: b.email } }; },
    async signOut() { this.guard('signOut'); return { ok: true }; },
    async batches() { this.guard('batches'); return { items: [{ id: 3, client_id: 1, client_name: 'iinovon', client_code: 'IIN', code: 'B002', product_name: 'Shoe Rack', quantity: 20, encoded: 0, left: 20, serial_prefix: 'IIN', next_serial: 'IIN-000001', key_batch_code: 'IIN01' }] }; },
    async startRun(id, hm) { this.guard('startRun'); return { run: { ...run } }; },
    async next() { this.guard('next'); if (!reserved) reserved = `IIN-${String(n++).padStart(6, '0')}`; return { serial: reserved }; },
    async keys(id, serial, uid) {
      this.guard('keys');
      assert.equal(serial, reserved);
      assert.match(uid, /^[0-9A-F]{14}$/);
      const k = {};
      for (const name of ['k0', 'k1', 'k2', 'k3', 'k4']) k[name] = randomBytes(16).toString('hex');
      issued.set(serial + uid, true);
      return { keys: k, sdm: { base_url: 'https://verify.example.com/t/IIN01', key_batch_code: 'IIN01' } };
    },
    async result(id, b) {
      this.guard('result:' + b.outcome);
      if (b.outcome === 'saved') {
        assert.ok(issued.has(b.serial + b.uid), 'keys released before saved');
        run.saved++; run.left--; reserved = null;
      } else run.set_aside++;
      run.next_serial = reserved || `IIN-${String(n).padStart(6, '0')}`;
      return { run: { ...run } };
    },
    async finish() { this.guard('finish'); return { run: { ...run }, log: [] }; },
  };
  return a;
}

function setup(opts) {
  const api = mockApi(opts);
  const sim = new SimulatedReader({ latencyMs: 0 });
  const readers = new ReaderManager({ pcsc: null, simulator: sim });
  const engine = new Engine({ api, readers, loadNtag, initial: { hasToken: true, station: { name: 'Office PC' } } });
  engine.refreshReaders();
  engine.setReader(SIM_ID);
  return { api, sim, engine };
}

function waitFor(engine, pred, ms = 5000) {
  return new Promise((resolve, reject) => {
    if (pred(engine.s)) return resolve(engine.s);
    const t = setTimeout(() => { engine.off('state', on); reject(new Error('timeout, screen=' + engine.s.screen)); }, ms);
    function on() { if (pred(engine.s)) { clearTimeout(t); engine.off('state', on); resolve(engine.s); } }
    engine.on('state', on);
  });
}

async function signedInWithRun(engine, howMany = '') {
  assert.equal(engine.s.screen, 'signin');
  const r = await engine.signIn({ email: 'op@iinovon.com', password: 'pw', code: '123 456' });
  assert.ok(r.ok);
  await waitFor(engine, (s) => s.batches.length > 0);
  const l = await engine.loadBatch({ batchId: 3, howMany });
  assert.ok(l.ok);
  assert.equal(engine.s.screen, 'ready');
}

test('full run: 3 saved, one not-blank set aside keeps its serial, finish', async () => {
  const { api, sim, engine } = setup({ planned: 4 });
  const states = [];
  engine.on('state', (s) => states.push(s));
  await signedInWithRun(engine, '4');
  engine.start();
  assert.equal(engine.s.screen, 'encoding');

  await sim.simulate('place');
  await waitFor(engine, (s) => s.screen === 'saved');
  assert.equal(engine.s.outcome.serial, 'IIN-000001');
  assert.equal(engine.s.run.saved, 1);
  // every step 1..6 was reported
  const stepsSeen = new Set(states.filter((s) => s.screen === 'encoding' && s.tag).map((s) => s.tag.step));
  for (let i = 1; i <= 6; i++) assert.ok(stepsSeen.has(i), 'step ' + i);

  await sim.simulate('place_not_blank'); // swap: removes the old tag, places a non-blank one
  await waitFor(engine, (s) => s.screen === 'set_aside');
  assert.equal(engine.s.outcome.kind, 'not_blank');
  assert.equal(engine.s.outcome.keptSerial, 'IIN-000002');
  assert.equal(engine.s.run.set_aside, 1);

  await sim.simulate('place'); // the kept serial goes on the next tag
  await waitFor(engine, (s) => s.screen === 'saved' && s.run.saved === 2);
  assert.equal(engine.s.outcome.serial, 'IIN-000002');

  await sim.simulate('place');
  await waitFor(engine, (s) => s.screen === 'saved' && s.run.saved === 3);
  assert.equal(engine.s.outcome.serial, 'IIN-000003');

  assert.deepEqual(engine.s.log.map((e) => [e.serial, e.outcome]), [
    ['IIN-000003', 'saved'], ['IIN-000002', 'saved'], ['IIN-000002', 'set_aside'], ['IIN-000001', 'saved'],
  ]);
  // keys never reach the renderer snapshot
  assert.doesNotMatch(JSON.stringify(engine.snapshot()), /"k[0-4]"|sess|stn_/);

  const f = await engine.finish();
  assert.ok(f.ok);
  assert.equal(engine.s.screen, 'finished');
  assert.equal(engine.s.summary.run.saved, 3);
  assert.ok(api.calls.includes('finish'));
});

test('a step ≥4 failure tells the operator to destroy the tag; step 2 does not', async () => {
  const { sim, engine } = setup();
  await signedInWithRun(engine);
  engine.start();
  await sim.simulate('place_fail', { step: 4 });
  await waitFor(engine, (s) => s.screen === 'set_aside');
  assert.equal(engine.s.outcome.kind, 'destroy');
  assert.equal(engine.s.outcome.step, 4);
  await sim.simulate('place_fail', { step: 2 });
  await waitFor(engine, (s) => s.screen === 'set_aside' && s.outcome.step === 2);
  assert.equal(engine.s.outcome.kind, 'step_failed');
  assert.equal(engine.s.run.set_aside, 2);
  assert.equal(engine.s.run.saved, 0);
});

test('offline: nothing is encoded without the server, Try again resumes', async () => {
  const { api, sim, engine } = setup();
  await signedInWithRun(engine);
  engine.start();
  api.offline = true;
  await sim.simulate('place');
  await waitFor(engine, (s) => s.screen === 'offline');
  assert.equal(engine.s.run.saved, 0);
  assert.ok(!api.calls.includes('keys'));
  const r1 = await engine.retry();
  assert.equal(r1.ok, false);
  assert.equal(engine.s.screen, 'offline');
  api.offline = false;
  await sim.simulate('remove');
  const r2 = await engine.retry();
  assert.ok(r2.ok);
  assert.equal(engine.s.screen, 'ready');
  engine.start();
  await sim.simulate('place');
  await waitFor(engine, (s) => s.screen === 'saved');
  assert.equal(engine.s.run.saved, 1);
});

test('reader unplugged goes to reader_lost; Try again needs the reader back', async () => {
  const { sim, engine } = setup();
  await signedInWithRun(engine);
  await sim.simulate('unplug');
  assert.equal(engine.s.screen, 'reader_lost');
  assert.equal((await engine.retry()).ok, false);
  await sim.simulate('plug');
  assert.ok((await engine.retry()).ok);
  assert.equal(engine.s.screen, 'ready');
});

test('pause after this tag stops auto-continue', async () => {
  const { sim, engine } = setup();
  await signedInWithRun(engine);
  engine.start();
  const p = sim.simulate('place');
  await waitFor(engine, (s) => s.screen === 'encoding' && s.tag.step >= 1);
  engine.pause();
  assert.equal(engine.s.pauseRequested, true);
  await p;
  await waitFor(engine, (s) => s.screen === 'saved');
  assert.equal(engine.s.paused, true);
  await sim.simulate('place');
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(engine.s.screen, 'saved'); // no auto start while paused
  engine.start();
  await waitFor(engine, (s) => s.screen === 'saved' && s.run.saved === 2);
});

test('validation copy and revoked station', async () => {
  const { engine } = setup();
  let r = await engine.signIn({ email: '', password: '', code: '12' });
  assert.deepEqual(r.errors.map((e) => e.message), ['Enter your email', 'Enter your password', 'Enter the 6-digit code, or leave it empty']);
  r = await engine.signIn({ email: 'a@b.co', password: 'x', code: '000000' });
  assert.equal(engine.s.error.field, 'code');
  r = await engine.connect('');
  assert.equal(r.error.message, 'Paste the token from the iinovon console');
  r = await engine.connect('abc');
  assert.equal(r.error.message, 'That isn’t a station token. It starts with stn_');
  r = await engine.connect('stn_revokedrevokedrevoked1');
  assert.equal(engine.s.screen, 'revoked');
  r = await engine.connect('stn_Ab-_' + 'x'.repeat(36));
  assert.ok(r.ok);
  assert.equal(engine.s.screen, 'signin');
  await engine.signIn({ email: 'a@b.co', password: 'x', code: '123456' });
  await waitFor(engine, (s) => s.batches.length > 0);
  r = await engine.loadBatch({ batchId: '', howMany: '' });
  assert.equal(r.error.message, 'Choose a batch');
  r = await engine.loadBatch({ batchId: 3, howMany: '21' });
  assert.equal(r.error.message, 'Enter 1 to 20, or leave it empty for all left');
});

test('helpers', () => {
  assert.equal(sdmBaseUrl({ base_url: 'https://v.example.com/t/IIN01', key_batch_code: 'IIN01' }), 'https://v.example.com/t/IIN01');
  assert.equal(sdmBaseUrl({ base_url: 'https://v.example.com/', key_batch_code: 'IIN01' }), 'https://v.example.com/t/IIN01');
  assert.equal(normalizeBaseUrl('http://localhost:4200/'), 'http://localhost:4200');
  assert.throws(() => normalizeBaseUrl('http://api.example.com'));
  assert.equal(normalizeBaseUrl('https://api.example.com'), 'https://api.example.com');
});

test('StationApi maps network failure to offline and passes the token header', async () => {
  let seen = null;
  const okApi = new StationApi({ baseUrl: 'http://localhost:1', stationToken: 'stn_t', fetchImpl: async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ error: { code: 'station_revoked', message: 'no' } }), { status: 403 }); } });
  await assert.rejects(okApi.batches(), (e) => e.code === 'station_revoked' && e.status === 403);
  assert.equal(seen.init.headers['X-Station-Token'], 'stn_t');
  assert.equal(seen.url, 'http://localhost:1/station/api/batches');
  const down = new StationApi({ baseUrl: 'http://localhost:1', fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.batches(), (e) => e.code === 'offline');
});
