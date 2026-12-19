import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aesCmac,
  truncMac,
  an10922Diversify,
  diversifyKey,
  decryptPiccData,
  sdmSessionKeys,
  verifySunCmac,
  sunUrlTemplate,
  parseNdefUri,
  crc32nk,
} from '../src/index.js';

const hex = (s) => Buffer.from(s.replace(/\s+/g, ''), 'hex');

test('AES-CMAC RFC 4493 vectors', () => {
  const key = hex('2b7e1516 28aed2a6 abf71588 09cf4f3c');
  const msg = hex(
    '6bc1bee2 2e409f96 e93d7e11 7393172a ae2d8a57 1e03ac9c 9eb76fac 45af8e51 30c81c46 a35ce411 e5fbc119 1a0a52ef f69f2445 df4f9b17 ad2b417b e66c3710',
  );
  assert.equal(aesCmac(key, Buffer.alloc(0)).toString('hex'), 'bb1d6929e95937287fa37d129b756746');
  assert.equal(aesCmac(key, msg.subarray(0, 16)).toString('hex'), '070a16b46b4d4144f79bdd9dd04a287c');
  assert.equal(aesCmac(key, msg.subarray(0, 40)).toString('hex'), 'dfa66747de9ae63030ca32611497c827');
  assert.equal(aesCmac(key, msg).toString('hex'), '51f0bebf7e3b9d92fc49741779363cfe');
});

test('truncMac keeps bytes 1,3,...,15', () => {
  const m = Buffer.from([...Array(16).keys()]);
  assert.deepEqual([...truncMac(m)], [1, 3, 5, 7, 9, 11, 13, 15]);
});

test('AN10922 AES-128 diversification example', () => {
  const k = an10922Diversify(hex('00112233445566778899AABBCCDDEEFF'), hex('04782E21801D80 3042F5 4E585020416275'));
  assert.equal(k.toString('hex').toUpperCase(), 'A8DD63A3B89D54B37CA802473FDA9175');
});

test('diversifyKey is deterministic and depends on UID and key number', () => {
  const root = hex('00112233445566778899AABBCCDDEEFF');
  const a = diversifyKey(root, hex('04DE5F1EACC040'), 2);
  assert.deepEqual(a, diversifyKey(root, '04DE5F1EACC040', 2));
  assert.notDeepEqual(a, diversifyKey(root, hex('04DE5F1EACC041'), 2));
  assert.notDeepEqual(a, diversifyKey(root, hex('04DE5F1EACC040'), 3));
  assert.equal(a.length, 16);
});

test('AN12196 SUN example: PICCData decrypt', () => {
  const r = decryptPiccData(Buffer.alloc(16), 'EF963FF7828658A599F3041510671E88');
  assert.deepEqual(r, { uid: '04DE5F1EACC040', counter: 61 });
});

test('AN12196 SUN example: SDM session MAC key and CMAC', () => {
  const { macKey } = sdmSessionKeys(Buffer.alloc(16), '04DE5F1EACC040', 61);
  assert.equal(macKey.toString('hex').toUpperCase(), '3FB5F6E3A807A03D5E3570ACE393776F');
  assert.equal(verifySunCmac({ fileReadKey: Buffer.alloc(16), uid: '04DE5F1EACC040', counter: 61, cmacHex: '94EED9EE65337086' }), true);
  assert.equal(verifySunCmac({ fileReadKey: Buffer.alloc(16), uid: '04DE5F1EACC040', counter: 61, cmacHex: '94EED9EE65337087' }), false);
  assert.equal(verifySunCmac({ fileReadKey: Buffer.alloc(16), uid: '04DE5F1EACC040', counter: 62, cmacHex: '94EED9EE65337086' }), false);
});

test('decryptPiccData rejects bad input', () => {
  assert.equal(decryptPiccData(Buffer.alloc(16), 'zz'), null);
  assert.equal(decryptPiccData(Buffer.alloc(16), 'EF963FF7828658A599F3041510671E'), null);
  assert.equal(decryptPiccData(hex('01000000000000000000000000000000'), 'EF963FF7828658A599F3041510671E88'), null);
});

test('crc32nk = CRC-32 without final XOR', () => {
  // standard CRC-32("123456789") = CBF43926 -> NK = ~ = 340BC6D9, little-endian on the wire
  assert.equal(crc32nk(Buffer.from('123456789')).toString('hex'), 'd9c60b34');
});

test('sunUrlTemplate offsets point at the placeholders', () => {
  for (const base of ['https://verify.iinovontrutag.com/t/IIN01', 'http://localhost:3100/t/IIN01']) {
    const t = sunUrlTemplate(base);
    assert.equal(parseNdefUri(t.ndef), t.url);
    assert.equal(t.ndef.subarray(t.piccOffset - 5, t.piccOffset + 32).toString('ascii'), `picc=${'0'.repeat(32)}`);
    assert.equal(t.ndef.subarray(t.macOffset - 5, t.macOffset + 16).toString('ascii'), `cmac=${'0'.repeat(16)}`);
    assert.equal(t.macInputOffset, t.macOffset);
    assert.equal(t.ndef[6], base.startsWith('https') ? 0x04 : 0x03);
  }
});
