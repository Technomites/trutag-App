// The 6 Encoding Station steps for one NTAG 424 DNA tag.
import { Ntag424 } from './ntag424.js';
import { Ntag424Error } from './ev2.js';
import { sunUrlTemplate, parseNdefUri, parseSunUrl } from './ndef.js';
import { sunFileSettings } from './fileSettings.js';
import { decryptPiccData, verifySunCmac } from './sdm.js';

export const STEPS = Object.freeze({
  1: 'Read UID',
  2: 'Write link',
  3: 'Signed link',
  4: 'Change keys',
  5: 'Lock',
  6: 'Test read',
});

const NDEF_FILE = 0x02;
const ZERO_KEY = Buffer.alloc(16);
const KEY_VERSION = 0x01;

function normKeys(keys) {
  const out = {};
  for (const n of ['k0', 'k1', 'k2', 'k3', 'k4']) {
    let k = keys?.[n];
    if (typeof k === 'string') k = Buffer.from(k, 'hex');
    if (!Buffer.isBuffer(k) || k.length !== 16) throw new Ntag424Error(`Key ${n} is missing or not 16 bytes`, { code: 'bad_keys' });
    out[n] = k;
  }
  return out;
}

// Best-effort name from GetVersion hardware info (NXP vendor 04).
function chipName(h) {
  if (h.vendorId !== 0x04) return 'non-NXP chip';
  if (h.type === 0x04 && h.major === 0x30) return 'NTAG 424 DNA';
  if (h.type === 0x04 && h.major === 0x10) return 'NTAG 413 DNA';
  if (h.type === 0x04) return 'NXP NTAG (not 424 DNA)';
  if (h.type === 0x01) return `MIFARE DESFire EV${h.major === 0x00 ? '1' : h.major === 0x12 ? '2' : h.major === 0x33 ? '3' : '?'}`;
  if (h.type === 0x08) return 'MIFARE DESFire Light';
  return 'NXP chip (not NTAG 424 DNA)';
}

/**
 * Personalize a factory-blank tag.
 * @param {object} p
 * @param {(apdu: Buffer) => Promise<Buffer>} p.transceive
 * @param {{k0,k1,k2,k3,k4}|((uid: string) => Promise<{k0,k1,k2,k3,k4}>)} p.keys Buffers or hex strings,
 *        or an async function called with the UID after step 1 (keys are diversified by UID on the server).
 * @param {string} p.baseUrl e.g. https://verify.iinovontrutag.com/t/IIN01
 * @param {(step: number, name: string) => void} [p.onStep]
 * @returns {Promise<{ uid: string, testUrl: string }>}
 */
export async function personalize({ transceive, keys, baseUrl, onStep }) {
  const tag = new Ntag424(transceive);
  const template = sunUrlTemplate(baseUrl);
  let step = 0;
  const begin = (n) => {
    step = n;
    if (onStep) onStep(n, STEPS[n]);
  };

  try {
    // 1 Read UID + factory-blank check
    begin(1);
    await tag.selectApplication();
    let uid = null;
    try {
      uid = await tag.getUid();
    } catch (e) {
      if (!(e instanceof Ntag424Error) || e.code !== 'uid_unavailable') throw e;
    }
    try {
      await tag.authenticateEV2First(0, ZERO_KEY);
    } catch (e) {
      if (e instanceof Ntag424Error && e.code === 'auth_failed') {
        throw new Ntag424Error('This tag is not factory-blank (key 0 is not the default key)', { code: 'not_blank', sw: e.sw, cause: e });
      }
      // 91 1C = the chip doesn't know AuthenticateEV2First: it isn't an NTAG 424 DNA. Name what it is, if it says.
      if (e instanceof Ntag424Error && e.sw === 0x911c) {
        let chip = 'unknown chip';
        try {
          const v = await tag.getVersion();
          const h = v.hardware;
          const hex = (n) => n.toString(16).padStart(2, '0').toUpperCase();
          chip = `${chipName(h)} (vendor ${hex(h.vendorId)}, type ${hex(h.type)}, version ${h.major}.${h.minor}, storage ${hex(h.storageSize)})`;
        } catch { /* keep unknown */ }
        const err = new Ntag424Error(`This is not an NTAG 424 DNA tag: ${chip}`, { code: 'wrong_chip', sw: e.sw, cause: e });
        err.chip = chip;
        throw err;
      }
      throw e;
    }
    if (!uid) uid = (await tag.getCardUid()).toString('hex').toUpperCase();
    const k = normKeys(typeof keys === 'function' ? await keys(uid) : keys);

    // 2 Write link (NDEF file 02, plain - free write access on a blank tag)
    begin(2);
    await tag.writeData(NDEF_FILE, 0, template.ndef, 'plain');

    // 3 Signed link: enable SDM (PICC encrypted with key 1, MAC with key 2, read free)
    begin(3);
    const sdmArgs = {
      piccOffset: template.piccOffset,
      macInputOffset: template.macInputOffset,
      macOffset: template.macOffset,
      metaReadKey: 1,
      fileReadKey: 2,
    };
    await tag.changeFileSettings(NDEF_FILE, sunFileSettings({ ...sdmArgs, locked: false }));

    // 4 Change keys (1..4 first, then application master key 0 which ends the session)
    begin(4);
    for (const n of [1, 2, 3, 4]) await tag.changeKey(n, ZERO_KEY, k[`k${n}`], KEY_VERSION);
    await tag.changeKey(0, ZERO_KEY, k.k0, KEY_VERSION);

    // 5 Lock: write / read-write / change access -> key 0
    begin(5);
    await tag.authenticateEV2First(0, k.k0);
    await tag.changeFileSettings(NDEF_FILE, sunFileSettings({ ...sdmArgs, locked: true }));

    // 6 Test read like a phone (fresh select, unauthenticated plain read) and verify the SUN message
    begin(6);
    await tag.selectApplication();
    const img = await tag.readData(NDEF_FILE, 0, template.ndef.length, 'plain');
    const testUrl = parseNdefUri(img);
    const parts = testUrl && parseSunUrl(testUrl);
    if (!parts) throw new Ntag424Error('Test read: the tag did not return a signed link', { code: 'verify_failed' });
    const picc = decryptPiccData(k.k1, parts.picc);
    if (!picc) throw new Ntag424Error('Test read: PICC data did not decrypt', { code: 'verify_failed' });
    if (picc.uid !== uid) throw new Ntag424Error('Test read: UID in the link does not match the tag', { code: 'verify_failed' });
    if (!verifySunCmac({ fileReadKey: k.k2, uid: picc.uid, counter: picc.counter, cmacHex: parts.cmac })) {
      throw new Ntag424Error('Test read: link signature did not verify', { code: 'verify_failed' });
    }
    return { uid, testUrl };
  } catch (e) {
    if (e instanceof Ntag424Error) {
      if (e.step == null) e.step = step;
      throw e;
    }
    throw new Ntag424Error(e?.message ?? String(e), { step, code: 'error', cause: e });
  }
}
