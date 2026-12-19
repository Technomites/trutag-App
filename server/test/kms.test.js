import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { VirtualTag, personalize, decryptPiccData, verifySunCmac, parseSunUrl } from 'ntag424';

let kms;
before(async () => {
  process.env.KMS_MASTER_KEY = 'a1'.repeat(32);
  kms = await import('../src/lib/kms.js');
  kms._resetForTests();
});

test('wrap format and unwrap determinism', async () => {
  const w = await kms.createBatchRootKey();
  assert.match(w, /^local-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  const w2 = await kms.createBatchRootKey();
  assert.notEqual(w, w2);
  const a = await kms.tagKeys(w, '04DE5F1EACC040');
  const b = await kms.tagKeys(w, '04de5f1eacc040');
  for (const k of ['k0', 'k1', 'k2', 'k3', 'k4']) {
    assert.equal(a[k].length, 16);
    assert.deepEqual(a[k], b[k]);
  }
  assert.deepEqual(await kms.metaReadKey(w), a.k1);
  assert.deepEqual(await kms.fileReadKey(w, '04DE5F1EACC040'), a.k2);
  assert.notDeepEqual((await kms.tagKeys(w2, '04DE5F1EACC040')).k0, a.k0);
});

test('two UIDs: all keys differ except k1', async () => {
  const w = await kms.createBatchKey();
  const a = await kms.deriveTagKeys(w, '04DE5F1EACC040');
  const b = await kms.deriveTagKeys(w, '04112233445566');
  assert.deepEqual(a.k1, b.k1);
  for (const k of ['k0', 'k2', 'k3', 'k4']) assert.notDeepEqual(a[k], b[k]);
  const all = new Set(Object.values(a).map((x) => x.toString('hex')));
  assert.equal(all.size, 5);
});

test('tampered wrapped key and wrong master key are rejected', async () => {
  const w = await kms.createBatchRootKey();
  const parts = w.split('.');
  const ct = Buffer.from(parts[2], 'base64url');
  ct[0] ^= 1;
  parts[2] = ct.toString('base64url');
  await assert.rejects(kms.metaReadKey(parts.join('.')));
  await assert.rejects(kms.metaReadKey('nope'));
  await assert.rejects(kms.tagKeys(w, 'XYZ'));
  process.env.KMS_MASTER_KEY = 'b2'.repeat(32);
  kms._resetForTests();
  await assert.rejects(kms.metaReadKey(w));
  process.env.KMS_MASTER_KEY = 'a1'.repeat(32);
  kms._resetForTests();
  await kms.metaReadKey(w);
});

test('end to end: station personalizes with KMS keys, server verifies a tap', async () => {
  const w = await kms.createBatchRootKey();
  const tag = new VirtualTag();
  await personalize({
    transceive: (apdu) => tag.transceive(apdu),
    keys: (uid) => kms.tagKeys(w, uid),
    baseUrl: 'https://verify.iinovontrutag.com/t/IIN01',
  });
  const { picc, cmac } = parseSunUrl(tag.tap());
  const p = decryptPiccData(await kms.metaReadKey(w), picc);
  assert.equal(p.uid, tag.uidHex);
  assert.equal(verifySunCmac({ fileReadKey: await kms.fileReadKey(w, p.uid), uid: p.uid, counter: p.counter, cmacHex: cmac }), true);
});
