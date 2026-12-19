// DEV ONLY: fills the "Demo Apparel" client (code DMA) with a complete, realistic data set:
// users with passwords, 2 key batches, 30 products with details, 10 batches, ~150 simulated encoded tags
// (real per-tag keys, via the Encoding Station's personalize code), encoding runs at station Innovon-Huzaifa,
// ~400 taps through the real verify path (genuine, link already used, not genuine) spread over 60 days,
// alerts (some checked), warranty registrations and counterfeit reports.
//   node --env-file-if-exists=.env src/seedDemoApparel.js
// Refuses to run when Demo Apparel already has products.
import { personalize, VirtualTag } from 'ntag424';
import { pool, q, one } from './db.js';
import { createBatchRootKey, tagKeys } from './lib/kms.js';
import { hashPassword } from './lib/security.js';
import { verifyTap } from './routes/public.js';

if (process.env.NODE_ENV === 'production') {
  console.error('[seed:apparel] Refusing to run with NODE_ENV=production.');
  process.exit(1);
}

const VERIFY = (process.env.VERIFY_BASE_URL || 'http://localhost:3100').replace(/\/$/, '');
const PASSWORD = 'Demo@Apparel2026';
const DAY = 86_400_000;
const NOW = Date.now();

// Deterministic pseudo-random, so a re-seed gives the same picture.
let seed = 20261217;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));
// A time `days` ago at a random hour, never in the future.
const ago = (days, hourFrom = 9, hourTo = 22) => new Date(Math.min(NOW - between(5, 90) * 60_000,
  NOW - days * DAY + (between(hourFrom, hourTo) - 12) * 3_600_000 + between(0, 59) * 60_000));

const CITIES = [
  ['Pakistan', 'Lahore'], ['Pakistan', 'Lahore'], ['Pakistan', 'Lahore'], ['Pakistan', 'Karachi'], ['Pakistan', 'Karachi'],
  ['Pakistan', 'Karachi'], ['Pakistan', 'Islamabad'], ['Pakistan', 'Rawalpindi'], ['Pakistan', 'Faisalabad'], ['Pakistan', 'Multan'],
  ['Pakistan', 'Peshawar'], ['Pakistan', 'Sialkot'], ['Pakistan', 'Gujranwala'], ['Pakistan', 'Hyderabad'], ['United Arab Emirates', 'Dubai'],
];
const UAS = [
  'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Linux; Android 13; Redmi Note 12) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 14; Infinix X6833B) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 12; vivo Y21) AppleWebKit/537.36 Chrome/129.0 Mobile Safari/537.36',
];
const NAMES = ['Ali Raza', 'Fatima Noor', 'Hamza Sheikh', 'Zainab Iqbal', 'Omar Farooq', 'Hira Aslam', 'Saad Qureshi', 'Mahnoor Butt',
  'Talha Mirza', 'Iqra Javed', 'Danish Khan', 'Amna Siddiqui', 'Fahad Chaudhry', 'Rabia Anwar', 'Kashif Mehmood', 'Sana Rafiq',
  'Waqas Hussain', 'Maryam Saleem', 'Junaid Akhtar', 'Areeba Tahir', 'Imran Yousaf', 'Nimra Shah', 'Asad Ali', 'Kiran Baig'];
const SHOPS = ['Demo Apparel, Packages Mall Lahore', 'Demo Apparel, Dolmen Mall Karachi', 'Demo Apparel, Centaurus Islamabad',
  'Demo Apparel online store', 'Demo Apparel, Emporium Mall Lahore', 'Demo Apparel, Lucky One Mall Karachi', 'Daraz.pk'];

const PRODUCTS = [
  // name, sku, category, details
  ['Classic Cotton Kurta – White', 'DMA-KU-101', 'Men · Kurta', [['Fabric', '100% cotton'], ['Fit', 'Regular'], ['Sizes', 'S, M, L, XL']]],
  ['Embroidered Kurta – Navy', 'DMA-KU-102', 'Men · Kurta', [['Fabric', 'Cotton blend'], ['Work', 'Neckline embroidery'], ['Sizes', 'S – XXL']]],
  ['Wash & Wear Shalwar Kameez – Grey', 'DMA-SK-110', 'Men · Shalwar kameez', [['Fabric', 'Wash & wear'], ['Fit', 'Regular'], ['Sizes', 'S – XXL']]],
  ['Linen Kurta – Olive', 'DMA-KU-103', 'Men · Kurta', [['Fabric', 'Pure linen'], ['Fit', 'Relaxed'], ['Sizes', 'M, L, XL']]],
  ['Waistcoat – Charcoal', 'DMA-WC-120', 'Men · Waistcoat', [['Fabric', 'Wool blend'], ['Lining', 'Satin'], ['Sizes', '36 – 44']]],
  ['Oxford Dress Shirt – Sky Blue', 'DMA-SH-130', 'Men · Shirts', [['Fabric', 'Oxford cotton'], ['Fit', 'Slim'], ['Collar', 'Button-down']]],
  ['Polo Shirt – Maroon', 'DMA-PO-131', 'Men · Shirts', [['Fabric', 'Pique cotton'], ['Fit', 'Regular'], ['Sizes', 'S – XXL']]],
  ['Slim Fit Chinos – Khaki', 'DMA-CH-140', 'Men · Trousers', [['Fabric', 'Stretch cotton'], ['Fit', 'Slim'], ['Waist', '28 – 38']]],
  ['Stretch Denim Jeans – Indigo', 'DMA-DN-150', 'Men · Denim', [['Fabric', '98% cotton, 2% elastane'], ['Fit', 'Slim tapered'], ['Waist', '28 – 38']]],
  ['Denim Jacket – Stone Wash', 'DMA-DN-151', 'Men · Denim', [['Fabric', '100% cotton denim'], ['Fit', 'Regular'], ['Sizes', 'S – XL']]],
  ['Printed Lawn 3-Piece – Rose', 'DMA-LW-201', 'Women · Lawn', [['Fabric', 'Lawn (shirt), chiffon (dupatta)'], ['Pieces', 'Shirt, dupatta, trouser'], ['Type', 'Unstitched']]],
  ['Embroidered Lawn 3-Piece – Mint', 'DMA-LW-202', 'Women · Lawn', [['Fabric', 'Lawn, embroidered front'], ['Pieces', '3-piece'], ['Type', 'Unstitched']]],
  ['Khaddar 2-Piece – Mustard', 'DMA-KH-210', 'Women · Winter', [['Fabric', 'Khaddar'], ['Pieces', 'Shirt, trouser'], ['Type', 'Stitched']]],
  ['Silk Formal Suit – Emerald', 'DMA-FM-220', 'Women · Formal', [['Fabric', 'Raw silk'], ['Work', 'Hand embellished'], ['Type', 'Stitched']]],
  ['Chiffon Dupatta – Ivory', 'DMA-DP-230', 'Women · Dupatta', [['Fabric', 'Chiffon'], ['Size', '2.5 m'], ['Work', 'Lace border']]],
  ['Straight Trousers – Black', 'DMA-TR-240', 'Women · Bottoms', [['Fabric', 'Cotton'], ['Fit', 'Straight'], ['Sizes', 'XS – L']]],
  ['Pashmina Shawl – Burgundy', 'DMA-SW-250', 'Women · Shawls', [['Fabric', 'Pashmina blend'], ['Size', '2 m x 1 m'], ['Care', 'Dry clean only']]],
  ['Kids Kurta Pajama – Sky', 'DMA-KD-301', 'Kids', [['Fabric', 'Cotton'], ['Ages', '2 – 12 years'], ['Pieces', 'Kurta, pajama']]],
  ['Kids Party Frock – Pink', 'DMA-KD-302', 'Kids', [['Fabric', 'Net with lining'], ['Ages', '3 – 10 years'], ['Work', 'Sequins']]],
  ['Kids Denim Dungaree', 'DMA-KD-303', 'Kids', [['Fabric', 'Soft denim'], ['Ages', '1 – 6 years'], ['Closure', 'Snap buttons']]],
  ['Leather Peshawari Chappal – Brown', 'DMA-FW-401', 'Footwear', [['Upper', 'Genuine leather'], ['Sole', 'Tyre rubber'], ['Sizes', '7 – 11']]],
  ['Leather Khussa – Gold', 'DMA-FW-402', 'Footwear', [['Upper', 'Leather with zari'], ['Sole', 'Leather'], ['Sizes', '36 – 41']]],
  ['Canvas Sneakers – White', 'DMA-FW-403', 'Footwear', [['Upper', 'Canvas'], ['Sole', 'Vulcanised rubber'], ['Sizes', '39 – 45']]],
  ['Leather Belt – Black', 'DMA-AC-501', 'Accessories', [['Material', 'Full-grain leather'], ['Buckle', 'Brushed steel'], ['Sizes', '30 – 42']]],
  ['Leather Wallet – Tan', 'DMA-AC-502', 'Accessories', [['Material', 'Genuine leather'], ['Slots', '8 cards, 2 notes'], ['RFID', 'Blocking lining']]],
  ['Handbag – Beige', 'DMA-AC-503', 'Accessories', [['Material', 'Faux leather'], ['Size', '30 x 22 x 12 cm'], ['Strap', 'Detachable']]],
  ['Woollen Muffler – Grey', 'DMA-AC-504', 'Accessories', [['Material', 'Merino wool blend'], ['Size', '180 x 30 cm'], ['Care', 'Hand wash']]],
  ['Attar – Oud Royale 12 ml', 'DMA-FR-601', 'Fragrance', [['Type', 'Alcohol-free attar'], ['Volume', '12 ml'], ['Notes', 'Oud, rose, amber']]],
  ['Eau de Parfum – Midnight 100 ml', 'DMA-FR-602', 'Fragrance', [['Type', 'Eau de parfum'], ['Volume', '100 ml'], ['Notes', 'Bergamot, vetiver, musk']]],
  ['Gift Box – Kurta & Attar', 'DMA-GB-701', 'Gift sets', [['Contents', 'Cotton kurta, 12 ml attar'], ['Packaging', 'Rigid gift box'], ['Sizes', 'M, L, XL']]],
];
const COMMON = [['Made in', 'Pakistan'], ['Care', 'Machine wash cold, do not bleach'], ['Exchange', 'Within 14 days with receipt']];

// code, product index, key batch (0 = DMA01 plain, 1 = DMA02 tag-tamper), quantity, how many encoded, made days ago
const BATCHES = [
  ['DMA-B001', 0, 0, 30, 30, 62], ['DMA-B002', 10, 0, 25, 25, 55], ['DMA-B003', 8, 0, 20, 20, 48],
  ['DMA-B004', 13, 1, 20, 20, 40], ['DMA-B005', 20, 0, 15, 10, 33], ['DMA-B006', 27, 1, 15, 15, 26],
  ['DMA-B007', 11, 0, 20, 8, 18], ['DMA-B008', 4, 0, 12, 0, 9], ['DMA-B009', 23, 1, 10, 0, 5], ['DMA-B010', 1, 0, 25, 25, 21],
];

async function main() {
  const client = await one("SELECT * FROM client WHERE code = 'DMA'");
  if (!client) throw new Error('Client DMA (Demo Apparel) not found.');
  const cid = client.id;
  if ((await one('SELECT COUNT(*) n FROM product WHERE client_id = ?', [cid])).n > 0) {
    console.log('[seed:apparel] Demo Apparel already has products. Nothing to do.');
    return;
  }
  const station = await one("SELECT id FROM station WHERE name = 'Innovon-Huzaifa'");
  const staff = await one("SELECT id FROM staff WHERE email = 'admin@iinovontrutag.com'");
  if (!station || !staff) throw new Error('Station Innovon-Huzaifa or the Super Admin is missing.');
  const roles = Object.fromEntries((await q('SELECT id, name FROM role WHERE client_id = ?', [cid])).map((r) => [r.name, r.id]));

  // 1. Client profile and settings. Alert emails are switched off while taps run (no mail storm), then restored.
  await q("UPDATE client SET website = 'https://demo-apparel.test', theme_color = '#1F3A5F', support_whatsapp = '+92 300 1234567' WHERE id = ?", [cid]);
  await q("UPDATE client_settings SET alert_emails = ?, alert_each_not_genuine = 0, daily_summary = 1, show_warranty_button = 1, show_tap_count = 1 WHERE client_id = ?",
    [JSON.stringify(['admin@demo-apparel.test', 'quality@demo-apparel.test']), cid]);

  // 2. Users (all with the same demo password).
  const hash = await hashPassword(PASSWORD);
  await q("UPDATE user SET status = 'active', password_hash = ?, invite_token_hash = NULL, invite_expires_at = NULL, phone = '+92 300 1111222', last_sign_in_at = ? WHERE client_id = ? AND email = 'admin@demo-apparel.test'",
    [hash, ago(0), cid]);
  const admin = await one("SELECT id FROM user WHERE client_id = ? AND email = 'admin@demo-apparel.test'", [cid]);
  const USERS = [
    ['Sara Khan', 'sara.khan@demo-apparel.test', '+92 321 4455667', 'Manager', 'active', 1],
    ['Bilal Ahmed', 'bilal.ahmed@demo-apparel.test', '+92 333 7788990', 'Staff', 'active', 2],
    ['Ayesha Malik', 'ayesha.malik@demo-apparel.test', '+92 345 1212343', 'Read-only', 'active', 6],
    ['Hassan Raza', 'hassan.raza@demo-apparel.test', '+92 301 5656787', 'Staff', 'active', 3],
    ['Usman Tariq', 'usman.tariq@demo-apparel.test', '+92 312 9090121', 'Staff', 'deactivated', 40],
  ];
  const userIds = { admin: admin.id };
  for (const [name, email, phone, role, status, lastDays] of USERS) {
    const r = await q('INSERT INTO user (client_id, name, email, phone, role_id, status, password_hash, last_sign_in_at, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [cid, name, email, phone, roles[role], status, hash, ago(lastDays), ago(60 + between(0, 10))]);
    userIds[email] = r.insertId;
  }
  console.log(`[seed:apparel] Users ready (${USERS.length + 1}). Password for all: ${PASSWORD}`);

  // 3. Key batches.
  const kbs = [];
  for (const [code, type, days] of [['DMA01', 'ntag424_plain', 70], ['DMA02', 'ntag424_tagtamper', 45]]) {
    const wrapped = await createBatchRootKey();
    const r = await q('INSERT INTO key_batch (client_id, code, label_type, capacity, wrapped_root_key, created_at) VALUES (?,?,?,10000,?,?)', [cid, code, type, wrapped, ago(days)]);
    kbs.push({ id: r.insertId, code, wrapped });
  }

  // 4. Product categories, then products with details (each linked to its category).
  const categoryIds = {};
  for (const category of new Set(PRODUCTS.map((p) => p[2]))) {
    // ON DUPLICATE KEY: reuse a category left over from an earlier run.
    const r = await q(`INSERT INTO product_category (client_id, name, created_by, created_at) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`, [cid, category, admin.id, ago(76)]);
    categoryIds[category] = r.insertId;
  }
  const productIds = [];
  for (const [i, [name, sku, category, details]] of PRODUCTS.entries()) {
    const gtin = `896${String(4510000000 + i * 137).padStart(10, '0')}`;
    const r = await q('INSERT INTO product (client_id, name, sku, gtin, category_id, url, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [cid, name, sku, gtin, categoryIds[category], `https://demo-apparel.test/p/${sku.toLowerCase()}`, admin.id, ago(75 - i)]);
    productIds.push(r.insertId);
    for (const [pos, [label, value]] of [...details, ...COMMON].entries()) {
      await q('INSERT INTO product_detail (product_id, label, value, position) VALUES (?,?,?,?)', [r.insertId, label, value, pos]);
    }
  }
  console.log(`[seed:apparel] ${Object.keys(categoryIds).length} product categories, ${PRODUCTS.length} products with details.`);

  // 5. Batches, then encoding runs at the station with real per-tag keys.
  let serialNext = 1;
  const tags = []; // { id, serial, vt, kb, encodedDays }
  for (const [code, pi, ki, qty, encoded, madeDays] of BATCHES) {
    const kb = kbs[ki];
    const from = serialNext, to = from + qty - 1;
    serialNext = to + 1;
    const made = ago(madeDays);
    const b = await q('INSERT INTO batch (client_id, product_id, key_batch_id, code, quantity, serial_prefix, serial_from, serial_to, made_on, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [cid, productIds[pi], kb.id, code, qty, 'DMA', from, to, made.toISOString().slice(0, 10), admin.id, made]);
    await q('UPDATE key_batch SET used = used + ? WHERE id = ?', [qty, kb.id]);
    if (!encoded) continue;

    const encDays = madeDays - 2;
    const start = ago(encDays, 10, 12);
    const setAside = encoded >= 20 ? 1 : 0;
    const run = await q("INSERT INTO encode_run (station_id, staff_id, client_id, batch_id, planned, saved, set_aside, status, started_at, finished_at) VALUES (?,?,?,?,?,?,?, 'finished', ?, ?)",
      [station.id, staff.id, cid, b.insertId, encoded, encoded, setAside, start, new Date(start.getTime() + encoded * 25_000 + 120_000)]);
    const baseUrl = `${VERIFY}/t/${kb.code}`;
    for (let n = from; n < from + encoded; n++) {
      const serial = `DMA-${String(n).padStart(6, '0')}`;
      const at = new Date(start.getTime() + (n - from + 1) * 25_000);
      if (setAside && n === from + 3) {
        // A label that failed the write check and was set aside before the good one.
        await q("INSERT INTO encode_event (run_id, serial, uid, outcome, step, reason, at) VALUES (?,?,NULL,'set_aside',3,'Write check failed: label moved off the reader',?)", [run.insertId, serial, new Date(at.getTime() - 10_000)]);
      }
      const vt = new VirtualTag();
      await personalize({ transceive: (a) => vt.transceive(a), keys: (uid) => tagKeys(kb.wrapped, uid), baseUrl });
      const t = await q('INSERT INTO tag (client_id, batch_id, serial, uid, encoded_at, encoded_by, station_id) VALUES (?,?,?,?,?,?,?)',
        [cid, b.insertId, serial, vt.uidHex, at, staff.id, station.id]);
      await q("INSERT INTO key_request (station_id, staff_id, client_id, key_batch_id, run_id, serial, uid, result, ip, created_at) VALUES (?,?,?,?,?,?,?, 'released', '127.0.0.1', ?)",
        [station.id, staff.id, cid, kb.id, run.insertId, serial, vt.uidHex, at]);
      await q("INSERT INTO encode_event (run_id, serial, uid, outcome, step, at) VALUES (?,?,?,'saved',4,?)", [run.insertId, serial, vt.uidHex, at]);
      tags.push({ id: t.insertId, serial, vt, kb, encodedDays: encDays });
    }
  }
  console.log(`[seed:apparel] ${BATCHES.length} batches; ${tags.length} tags encoded at station Innovon-Huzaifa.`);

  // 6. Taps through the real verify path. Each scan is then moved to a believable time and place.
  const parse = (url) => {
    const u = new URL(url);
    return { key_batch: u.pathname.split('/').pop(), picc: u.searchParams.get('picc'), cmac: u.searchParams.get('cmac') };
  };
  const counts = { genuine: 0, not_genuine: 0, link_used: 0 };
  const place = async (scanId, when, sameAs) => {
    const [country, city] = sameAs ?? pick(CITIES);
    await q('UPDATE scan SET at = ?, country = ?, city = ?, ip = ?, user_agent = ? WHERE id = ?',
      [when, country, city, `39.${between(32, 62)}.${between(1, 254)}.${between(1, 254)}`, pick(UAS), scanId]);
    return [country, city];
  };
  const tapped = [];
  for (const t of tags) {
    const taps = rnd() < 0.18 ? 0 : between(1, 4);
    if (!taps) continue;
    // Taps happen after the product reached the shop: a few days after encoding, up to today.
    const firstDay = Math.max(0, t.encodedDays - between(4, 10));
    const days = Array.from({ length: taps }, () => between(0, firstDay)).sort((a, b) => b - a);
    let where = null;
    const urls = [];
    for (const d of days) {
      const url = t.vt.tap();
      urls.push(url);
      const r = await verifyTap({ ...parse(url), ip: '127.0.0.1', user_agent: 'seed' });
      counts[r.result]++;
      where = await place(r.scan_id, ago(d), rnd() < 0.8 ? where : null);
    }
    tapped.push({ ...t, urls, lastDay: days[days.length - 1], where });
  }
  // Link already used: someone re-opens an old link (screenshot / shared link).
  for (const t of tapped.filter((x) => x.urls.length >= 2).slice(0, 9)) {
    const r = await verifyTap({ ...parse(t.urls[0]), ip: '127.0.0.1', user_agent: 'seed' });
    counts[r.result]++;
    await place(r.scan_id, ago(Math.max(0, t.lastDay - between(0, 3))));
  }
  // Not genuine: tampered signature, damaged link, signature copied from another tag, unknown key batch.
  const fakes = tapped.slice(5, 13);
  for (const [i, t] of fakes.entries()) {
    let body;
    if (i % 4 === 0) { body = parse(t.vt.tap()); body.cmac = (body.cmac[0] === '0' ? '1' : '0') + body.cmac.slice(1); }
    else if (i % 4 === 1) body = { key_batch: t.kb.code, picc: 'ABCDEF0123456789ABCDEF0123456789', cmac: '0011223344556677' };
    else if (i % 4 === 2) { body = parse(t.vt.tap()); body.cmac = parse(tapped[i + 20].vt.tap()).cmac; }
    else body = { key_batch: 'DMA01', picc: 'ZZ', cmac: '' };
    const r = await verifyTap({ ...body, ip: '127.0.0.1', user_agent: 'seed' });
    counts[r.result]++;
    await place(r.scan_id, ago(between(0, 25)));
  }
  // Tag first/last tap times follow the moved scans.
  await q(`UPDATE tag t JOIN (SELECT tag_id, MIN(at) f, MAX(at) l FROM scan WHERE client_id = ? AND result = 'genuine' GROUP BY tag_id) s ON s.tag_id = t.id
           SET t.first_tap_at = s.f, t.last_tap_at = s.l WHERE t.client_id = ?`, [cid, cid]);
  console.log(`[seed:apparel] Taps: ${counts.genuine} genuine, ${counts.link_used} link already used, ${counts.not_genuine} not genuine.`);

  // 7. Alerts: older ones checked by the team, recent ones still open.
  const alerts = await q('SELECT a.id, s.at FROM alert a JOIN scan s ON s.id = a.scan_id WHERE a.client_id = ? ORDER BY s.at', [cid]);
  const checkers = [admin.id, userIds['sara.khan@demo-apparel.test']];
  for (const [i, a] of alerts.entries()) {
    if (i < Math.floor(alerts.length * 0.6)) {
      await q("UPDATE alert SET status = 'checked', checked_by = ?, checked_at = ? WHERE id = ?", [pick(checkers), new Date(new Date(a.at).getTime() + between(2, 30) * 3_600_000), a.id]);
    }
  }

  // 8. Warranty registrations (customers who tapped a genuine product) and counterfeit reports.
  const reg = tapped.filter(() => rnd() < 0.3).slice(0, 28);
  for (const t of reg) {
    const when = ago(Math.max(0, t.lastDay - between(0, 2)));
    await q('INSERT INTO warranty (client_id, tag_id, name, mobile, city, bought_on, shop, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [cid, t.id, pick(NAMES), `03${between(0, 4)}${between(10000000, 99999999)}`, (t.where ?? pick(CITIES))[1],
        new Date(when.getTime() - between(0, 5) * DAY).toISOString().slice(0, 10), pick(SHOPS), when]);
  }
  const bad = await q("SELECT id, tag_id, at FROM scan WHERE client_id = ? AND result <> 'genuine' ORDER BY at", [cid]);
  const REPORTS = [['Label looks different', 'Stall in Anarkali Bazaar, Lahore'], ['Price too low', 'Facebook Marketplace seller'],
    ['Seller unsure it’s real', 'Shop on Tariq Road, Karachi'], ['Tag says not genuine', 'Weekly bazaar, Rawalpindi'],
    ['Packaging damaged', 'Online order from Instagram page'], ['Label looks different', 'Small shop near Liberty Market, Lahore']];
  for (const [i, [reason, where]] of REPORTS.entries()) {
    const s = bad[i * 2 % bad.length];
    await q('INSERT INTO report (client_id, tag_id, scan_id, reason, where_found, mobile, status, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [cid, s.tag_id, s.id, reason, where, `03${between(0, 4)}${between(10000000, 99999999)}`, i < 3 ? 'checked' : 'new', new Date(new Date(s.at).getTime() + 600_000)]);
  }
  await q('UPDATE client_settings SET alert_each_not_genuine = 1 WHERE client_id = ?', [cid]);
  console.log(`[seed:apparel] ${alerts.length} alerts (${Math.floor(alerts.length * 0.6)} checked), ${reg.length} warranty registrations, ${REPORTS.length} reports.`);
  console.log(`[seed:apparel] Done. Sign in at /admin as admin@demo-apparel.test / ${PASSWORD}`);
}

try {
  await main();
} catch (e) {
  console.error('[seed:apparel] failed:', e);
  process.exitCode = 1;
} finally {
  await pool.end();
}
