// DEV ONLY demo data: `npm run seed:demo`. Creates the iinovon demo client, a key batch, a product, batch B001
// with 10 simulated encoded tags, and ~25 taps through the real verification code path.
// Creates NO user or staff accounts (no known passwords): use `npm run staff:create`.
import { personalize, VirtualTag } from 'ntag424';
import { pool, q, one, tx } from './db.js';
import { createBuiltinRoles } from './lib/permissions.js';
import { createBatchRootKey, tagKeys } from './lib/kms.js';
import { verifyTap } from './routes/public.js';
import { dumpTag, writeDemo, DEMO_FILE } from './demoTap.js';

if (process.env.NODE_ENV === 'production') {
  console.error('[seed:demo] Refusing to run with NODE_ENV=production. Demo data must never reach production.');
  process.exit(1);
}

const VERIFY = (process.env.VERIFY_BASE_URL || 'http://localhost:3100').replace(/\/$/, '');
const QTY = 10;

async function main() {
  if (await one("SELECT id FROM client WHERE code = 'IIN'")) {
    console.log('[seed:demo] Client IIN already exists. Nothing to do.');
    return;
  }

  // 1. Client, settings, roles, key batch, product, batch.
  const wrapped = await createBatchRootKey();
  const ids = await tx(async ({ q: tq }) => {
    const c = await tq("INSERT INTO client (name, code, website, status, theme_color) VALUES ('iinovon', 'IIN', 'https://iinovon.com', 'active', '#66B846')");
    const client_id = c.insertId;
    await tq("INSERT INTO client_settings (client_id, alert_emails) VALUES (?, '[]')", [client_id]);
    await createBuiltinRoles(tq, client_id);
    const kb = await tq("INSERT INTO key_batch (client_id, code, label_type, wrapped_root_key) VALUES (?, 'IIN01', 'ntag424_plain', ?)", [client_id, wrapped]);
    const cat = await tq("INSERT INTO product_category (client_id, name, description) VALUES (?, 'Home', 'Furniture and storage for the home')", [client_id]);
    const p = await tq("INSERT INTO product (client_id, name, sku, category_id) VALUES (?, 'Premium Metal Shoe Rack', 'IIN-SR-001', ?)", [client_id, cat.insertId]);
    const details = [['Material', 'Steel, powder coated'], ['Made in', 'Pakistan'], ['Warranty', '1 year']];
    for (const [i, [label, value]] of details.entries()) {
      await tq('INSERT INTO product_detail (product_id, label, value, position) VALUES (?,?,?,?)', [p.insertId, label, value, i]);
    }
    const b = await tq("INSERT INTO batch (client_id, product_id, key_batch_id, code, quantity, serial_prefix, serial_from, serial_to, made_on) VALUES (?,?,?, 'B001', ?, 'IIN', 1, ?, CURDATE())",
      [client_id, p.insertId, kb.insertId, QTY, QTY]);
    return { client_id, key_batch_id: kb.insertId, batch_id: b.insertId };
  });
  console.log('[seed:demo] Client iinovon (IIN), key batch IIN01, product IIN-SR-001, batch B001 created.');

  // 2. Simulate the Encoding Station: personalize 10 virtual tags with server-derived keys.
  const baseUrl = `${VERIFY}/t/IIN01`;
  const tags = {};
  for (let n = 1; n <= QTY; n++) {
    const serial = `IIN-${String(n).padStart(6, '0')}`;
    const vt = new VirtualTag();
    await personalize({ transceive: (a) => vt.transceive(a), keys: (uid) => tagKeys(wrapped, uid), baseUrl });
    await q('INSERT INTO tag (client_id, batch_id, serial, uid) VALUES (?,?,?,?)', [ids.client_id, ids.batch_id, serial, vt.uidHex]);
    tags[serial] = vt;
  }
  await q('UPDATE key_batch SET used = ? WHERE id = ?', [QTY, ids.key_batch_id]);
  console.log(`[seed:demo] Encoded ${QTY} simulated tags IIN-000001 … IIN-${String(QTY).padStart(6, '0')}.`);

  // 3. Taps through the same verify path as POST /public/api/verify.
  const parse = (url) => {
    const u = new URL(url);
    return { key_batch: u.pathname.split('/').pop(), picc: u.searchParams.get('picc'), cmac: u.searchParams.get('cmac') };
  };
  const ua = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
  const tap = (body) => verifyTap({ ...body, ip: '127.0.0.1', user_agent: ua });
  const counts = { genuine: 0, not_genuine: 0, link_used: 0 };
  const plan = [3, 2, 3, 2, 2, 3, 2, 2, 1, 1]; // 21 genuine taps
  let firstUrl = null;
  for (const [i, times] of plan.entries()) {
    const vt = tags[`IIN-${String(i + 1).padStart(6, '0')}`];
    for (let k = 0; k < times; k++) {
      const url = vt.tap();
      firstUrl ??= url;
      counts[(await tap(parse(url))).result]++;
    }
  }
  // 1 link used: replay a URL that was already verified.
  counts[(await tap(parse(firstUrl))).result]++;
  // 3 not genuine: tampered signature, damaged link, signature copied from another tag.
  const a = parse(tags['IIN-000002'].tap());
  a.cmac = (a.cmac[0] === '0' ? '1' : '0') + a.cmac.slice(1);
  counts[(await tap(a)).result]++;
  counts[(await tap({ key_batch: 'IIN01', picc: 'ABCDEF0123456789ABCDEF0123456789', cmac: '0011223344556677' })).result]++;
  const b = parse(tags['IIN-000004'].tap());
  b.cmac = parse(tags['IIN-000005'].tap()).cmac;
  counts[(await tap(b)).result]++;
  console.log(`[seed:demo] Taps: ${counts.genuine} genuine, ${counts.not_genuine} not genuine, ${counts.link_used} link already used.`);

  // 4. Keep the simulated tag states so a developer can make more real tap URLs.
  writeDemo({ tags: Object.fromEntries(Object.entries(tags).map(([s, vt]) => [s, dumpTag(vt)])) });
  console.log(`[seed:demo] Simulated tags saved to ${DEMO_FILE} (dev only).`);
  console.log('[seed:demo] New tap URL:  node server/src/demoTap.js IIN-000003');
  console.log('[seed:demo] No accounts were created. Make a Super Admin or operator with:  npm run staff:create');
}

try {
  await main();
} catch (e) {
  console.error('[seed:demo] failed:', e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
