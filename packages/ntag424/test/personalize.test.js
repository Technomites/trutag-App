import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  VirtualTag,
  Ntag424,
  Ntag424Error,
  personalize,
  decryptPiccData,
  verifySunCmac,
  parseSunUrl,
} from '../src/index.js';

const BASE = 'https://verify.iinovontrutag.com/t/IIN01';
const newKeys = () => ({ k0: randomBytes(16), k1: randomBytes(16), k2: randomBytes(16), k3: randomBytes(16), k4: randomBytes(16) });
const tx = (tag) => (apdu) => tag.transceive(apdu);

function verify(url, keys) {
  const p = parseSunUrl(url);
  assert.ok(p, `not a SUN url: ${url}`);
  assert.equal(p.base, BASE);
  const picc = decryptPiccData(keys.k1, p.picc);
  assert.ok(picc);
  return { ...picc, ok: verifySunCmac({ fileReadKey: keys.k2, uid: picc.uid, counter: picc.counter, cmacHex: p.cmac }), cmac: p.cmac };
}

test('VirtualTag -> personalize -> taps verify, counter increases', async () => {
  const tag = new VirtualTag();
  const keys = newKeys();
  const steps = [];
  const res = await personalize({ transceive: tx(tag), keys, baseUrl: BASE, onStep: (n, name) => steps.push([n, name]) });
  assert.deepEqual(steps.map((s) => s[0]), [1, 2, 3, 4, 5, 6]);
  assert.equal(res.uid, tag.uidHex);
  assert.match(res.uid, /^04[0-9A-F]{12}$/);
  const first = verify(res.testUrl, keys);
  assert.equal(first.ok, true);
  assert.equal(first.uid, res.uid);

  let last = first.counter;
  for (let i = 0; i < 4; i++) {
    const v = verify(tag.tap(), keys);
    assert.equal(v.ok, true);
    assert.equal(v.uid, res.uid);
    assert.equal(v.counter, last + 1);
    last = v.counter;
  }

  // tampered cmac fails
  const url = new URL(tag.tap());
  const c = url.searchParams.get('cmac');
  url.searchParams.set('cmac', (c[0] === 'A' ? 'B' : 'A') + c.slice(1));
  assert.equal(verify(url.toString(), keys).ok, false);

  // wrong file-read key fails
  const v = verify(tag.tap(), keys);
  const p = parseSunUrl(tag.tap());
  const picc = decryptPiccData(keys.k1, p.picc);
  assert.equal(verifySunCmac({ fileReadKey: keys.k3, uid: picc.uid, counter: picc.counter, cmacHex: p.cmac }), false);
  assert.ok(v.ok);
});

test('keys can be supplied lazily from the UID (station fetches them from the server)', async () => {
  const tag = new VirtualTag();
  const keys = newKeys();
  let seen = null;
  const res = await personalize({
    transceive: tx(tag),
    keys: async (uid) => {
      seen = uid;
      return Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v.toString('hex')]));
    },
    baseUrl: 'http://localhost:3100/t/DEV01',
  });
  assert.equal(seen, tag.uidHex);
  assert.match(res.testUrl, /^http:\/\/localhost:3100\/t\/DEV01\?picc=[0-9A-F]{32}&cmac=[0-9A-F]{16}$/);
});

test('after personalization the tag is locked and keys changed', async () => {
  const tag = new VirtualTag();
  const keys = newKeys();
  await personalize({ transceive: tx(tag), keys, baseUrl: BASE });
  const t = new Ntag424(tx(tag));
  await t.selectApplication();
  // plain write is denied now
  await assert.rejects(t.writeData(2, 0, Buffer.from('xx')), (e) => e instanceof Ntag424Error && e.sw === 0x919d);
  // zero key no longer works
  await t.selectApplication();
  await assert.rejects(t.authenticateEV2First(0, Buffer.alloc(16)), (e) => e.code === 'auth_failed');
  // new key 0 works and secure messaging round-trips
  await t.authenticateEV2First(0, keys.k0);
  const fs = await t.getFileSettings(2);
  assert.equal(fs.sdmEnabled, true);
  assert.deepEqual(fs.access, { readWrite: 0, change: 0, read: 0xe, write: 0 });
  assert.equal(fs.sdm.metaRead, 1);
  assert.equal(fs.sdm.fileRead, 2);
  assert.equal((await t.getCardUid()).toString('hex').toUpperCase(), tag.uidHex);
  const v = await t.getVersion();
  assert.equal(v.uid, tag.uidHex);
  await t.authenticateEV2First(3, keys.k3);
});

test('not factory-blank tag throws not_blank at step 1', async () => {
  const tag = new VirtualTag({ notBlank: true });
  await assert.rejects(personalize({ transceive: tx(tag), keys: newKeys(), baseUrl: BASE }), (e) => {
    assert.ok(e instanceof Ntag424Error);
    assert.equal(e.code, 'not_blank');
    assert.equal(e.step, 1);
    return true;
  });
});

for (const step of [1, 2, 3, 4, 5, 6]) {
  test(`failAtStep ${step} surfaces as Ntag424Error at that step`, async () => {
    const tag = new VirtualTag({ failAtStep: step });
    await assert.rejects(personalize({ transceive: tx(tag), keys: newKeys(), baseUrl: BASE }), (e) => {
      assert.ok(e instanceof Ntag424Error, String(e));
      assert.equal(e.step, step);
      return true;
    });
  });
}

test('plain GetVersion and FF CA on a blank tag', async () => {
  const tag = new VirtualTag({ uid: '04AABBCCDDEEFF' });
  const t = new Ntag424(tx(tag));
  await t.selectApplication();
  assert.equal(await t.getUid(), '04AABBCCDDEEFF');
  const v = await t.getVersion();
  assert.equal(v.hardware.vendorId, 0x04);
  const fs = await t.getFileSettings(2);
  assert.equal(fs.fileSize, 256);
  assert.equal(fs.sdmEnabled, false);
});
