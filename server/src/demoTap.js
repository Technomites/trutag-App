// DEV ONLY. Prints a fresh, valid tap URL for a demo tag made by `npm run seed:demo`:
//   node server/src/demoTap.js IIN-000003
// The simulated tag states (UID + keys) live in server/db/demo-tags.json, which only exists on a
// developer machine. Each run advances that tag's SDM read counter, like a real phone tap.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VirtualTag, parseChangeFileSettings } from 'ntag424';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEMO_FILE = path.join(here, '..', 'db', 'demo-tags.json');

/** VirtualTag → plain JSON (dev file only). */
export function dumpTag(t) {
  const files = {};
  for (const [n, f] of Object.entries(t.files)) {
    files[n] = { type: f.type, size: f.size, data: f.data.toString('hex'), settingsBytes: f.settingsBytes.toString('hex') };
  }
  return {
    uid: t.uidHex, keys: t.keys.map((k) => k.toString('hex')), keyVersions: [...t.keyVersions],
    sdmReadCtr: t.sdmReadCtr, changeFileSettingsCount: t.changeFileSettingsCount, files,
  };
}

/** Plain JSON → VirtualTag in the same state. */
export function loadTag(s) {
  const t = new VirtualTag({ uid: s.uid });
  t.keys = s.keys.map((k) => Buffer.from(k, 'hex'));
  t.keyVersions = [...s.keyVersions];
  t.sdmReadCtr = s.sdmReadCtr;
  t.changeFileSettingsCount = s.changeFileSettingsCount ?? 0;
  for (const [n, f] of Object.entries(s.files)) {
    const settingsBytes = Buffer.from(f.settingsBytes, 'hex');
    t.files[n] = { type: f.type, size: f.size, data: Buffer.from(f.data, 'hex'), settingsBytes, settings: parseChangeFileSettings(settingsBytes) };
  }
  return t;
}

export function readDemo() {
  return existsSync(DEMO_FILE) ? JSON.parse(readFileSync(DEMO_FILE, 'utf8')) : { warning: '', tags: {} };
}
export function writeDemo(d) {
  writeFileSync(DEMO_FILE, JSON.stringify({ ...d, warning: 'DEV ONLY: simulated tag keys. Never copy to a server.' }, null, 2));
}

async function main() {
  if (process.env.NODE_ENV === 'production') { console.error('demoTap is for development only.'); process.exit(1); }
  const serial = (process.argv[2] || '').toUpperCase();
  const d = readDemo();
  if (!serial || !d.tags[serial]) {
    console.error(`Usage: node server/src/demoTap.js <serial>\nKnown demo tags: ${Object.keys(d.tags).join(', ') || 'none (run npm run seed:demo first)'}`);
    process.exit(1);
  }
  const t = loadTag(d.tags[serial]);
  const url = t.tap();
  d.tags[serial] = dumpTag(t);
  writeDemo(d);
  console.log(url);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
