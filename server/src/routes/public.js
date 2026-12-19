// Customer API (/public/api). No auth, rate limited, never reveals internal ids or why a check failed.
// See CONTRACT.md "Customer API" and design/docs/03 F14–F15, 09 "Verify endpoint".
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { decryptPiccData, verifySunCmac } from 'ntag424';
import { q, one, tx } from '../db.js';
import { HttpError, bad, check, str, clientInfo, conflict, notFound } from '../lib/http.js';
import { randomToken, sha256 } from '../lib/security.js';
import { clientAudit } from '../lib/audit.js';
import { sendMail, webUrl, fmtPk } from '../lib/mail.js';
import { metaReadKey, fileReadKey } from '../lib/kms.js';

const router = Router();

const VIEW_TTL_MS = 10 * 60_000;
const FORM_TTL_MIN = 30;
const MOBILE_RE = /^03\d{2}[\s-]?\d{7}$/;
const KB_RE = /^[A-Za-z0-9]{2,12}$/;
const PICC_RE = /^[0-9A-Fa-f]{32}$/;
const CMAC_RE = /^[0-9A-Fa-f]{16}$/;

export const REPORT_REASONS = [
  'The tag says Not genuine',
  'The product looks fake or damaged',
  'The tag is missing or peeled',
  'Something else',
];
const REASON_KEYS = { not_genuine: 0, fake_or_damaged: 1, tag_missing: 2, other: 3 };

const limiter = (limit, windowMs) => rateLimit({
  windowMs, limit, standardHeaders: true, legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: { code: 'rate_limited', message: 'Too many tries from this network. Wait a few minutes and try again.' } }),
});
const verifyLimit = limiter(120, 60_000);
const readLimit = limiter(120, 60_000);
const formLimit = limiter(30, 15 * 60_000); // per IP; mobile carriers share IPs (CGNAT)

const hexUid = (u) => (Buffer.isBuffer(u) || u instanceof Uint8Array ? Buffer.from(u).toString('hex') : String(u)).toUpperCase();
const iso = (d) => (d ? new Date(d).toISOString() : null);

/**
 * The whole verification path, shared by POST /verify and the demo seed.
 * Returns { view_token, result, reason, scan_id }. `reason` is internal (stored on the scan, never sent to the customer).
 */
export async function verifyTap({ key_batch, picc, cmac, ip = null, user_agent = null }) {
  const kbCode = typeof key_batch === 'string' ? key_batch.trim().toUpperCase() : '';
  const piccHex = typeof picc === 'string' ? picc.trim() : '';
  const cmacHex = typeof cmac === 'string' ? cmac.trim() : '';

  let result = 'not_genuine', reason = null, client_id = null, tag = null, counter = null;
  const kb = KB_RE.test(kbCode) ? await one('SELECT id, client_id, code, wrapped_root_key FROM key_batch WHERE code = ?', [kbCode]) : null;

  if (!kb) {
    reason = 'unknown key batch';
  } else {
    client_id = kb.client_id;
    if (!PICC_RE.test(piccHex) || !CMAC_RE.test(cmacHex)) {
      reason = 'link damaged';
    } else {
      let picc_data = null;
      try { picc_data = decryptPiccData(await metaReadKey(kb.wrapped_root_key), piccHex); } catch { picc_data = null; }
      if (!picc_data) {
        reason = 'link damaged';
      } else {
        const uid = hexUid(picc_data.uid);
        counter = Number(picc_data.counter);
        // Always run the CMAC check (even for unknown UIDs) so timing doesn't tell them apart.
        let cmacOk = false;
        try {
          cmacOk = !!verifySunCmac({ fileReadKey: await fileReadKey(kb.wrapped_root_key, uid), uid: picc_data.uid, counter: picc_data.counter, cmacHex });
        } catch { cmacOk = false; }
        tag = await one(
          `SELECT t.id, t.status, t.last_counter, t.serial FROM tag t JOIN batch b ON b.id = t.batch_id
           WHERE t.uid = ? AND t.client_id = ? AND b.key_batch_id = ?`, [uid, kb.client_id, kb.id]);
        if (!tag) { reason = 'unknown tag'; }
        else if (!cmacOk) { reason = 'signature failed'; }
        else if (tag.status === 'void') { reason = 'tag void'; }
        else if (counter <= tag.last_counter) { result = 'link_used'; reason = 'counter not higher than last seen'; }
        else { result = 'genuine'; reason = null; }
      }
    }
  }

  const view_token = randomToken();
  const tagId = tag ? tag.id : null;
  const scan_id = await tx(async ({ q: tq, one: tone }) => {
    if (result === 'genuine') {
      // Re-check the counter under a row lock so two simultaneous taps can't both count.
      const t = await tone('SELECT last_counter FROM tag WHERE id = ? FOR UPDATE', [tag.id]);
      if (counter <= t.last_counter) { result = 'link_used'; reason = 'counter not higher than last seen'; }
      else {
        await tq('UPDATE tag SET last_counter = ?, taps = taps + 1, first_tap_at = COALESCE(first_tap_at, NOW(3)), last_tap_at = NOW(3) WHERE id = ?', [counter, tag.id]);
      }
    }
    const ins = await tq(
      `INSERT INTO scan (client_id, tag_id, counter, result, reason, key_batch_code, ip, user_agent, view_token_hash)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [client_id, tagId, counter, result, reason, kb ? kb.code : (kbCode.slice(0, 12) || null), ip, user_agent ? String(user_agent).slice(0, 255) : null, sha256(view_token)],
    );
    if (result !== 'genuine' && client_id) {
      await tq("INSERT INTO alert (client_id, scan_id, type, status) VALUES (?,?,?,'open')", [client_id, ins.insertId, result]);
    }
    return ins.insertId;
  });

  if (result === 'not_genuine' && client_id) {
    try { await alertEmails(client_id, { serial: tagId ? tag.serial : null, reason }); } catch (e) { console.error('[public] alert email failed', e.message); }
  }
  return { view_token, result, reason, scan_id };
}

async function alertEmails(client_id, { serial, reason }) {
  const s = await one(
    'SELECT c.name, cs.alert_emails, cs.alert_each_not_genuine FROM client c LEFT JOIN client_settings cs ON cs.client_id = c.id WHERE c.id = ?', [client_id]);
  if (!s?.alert_each_not_genuine) return;
  let list = s.alert_emails;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { list = []; } }
  if (!Array.isArray(list)) return;
  for (const to of list.filter((e) => typeof e === 'string' && e.includes('@'))) {
    await sendMail('alert', to, { client_name: s.name, when: fmtPk(new Date()), serial, reason, link: webUrl('/dashboard/alerts') });
  }
}

router.post('/verify', verifyLimit, async (req, res) => {
  const { ip, ua } = clientInfo(req);
  const b = req.body || {};
  const { view_token } = await verifyTap({
    key_batch: b.key_batch, picc: b.picc, cmac: b.cmac, ip,
    user_agent: typeof b.user_agent === 'string' && b.user_agent ? b.user_agent : ua,
  });
  res.set('Cache-Control', 'no-store');
  res.json({ view_token });
});

const tapAgain = () => new HttpError(410, 'tap_again', 'Tap the tag again to check this product.');

/** Short customer-facing reference for a scan (e.g. "7F3K-2Q"). Not the internal id. */
const reference = (view_token_hash) => {
  const s = BigInt('0x' + view_token_hash.slice(0, 12)).toString(36).toUpperCase().padStart(6, '0').slice(-6);
  return `${s.slice(0, 4)}-${s.slice(4)}`;
};

router.get('/result/:token', readLimit, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const token = String(req.params.token || '');
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw tapAgain();
  const scan = await one('SELECT * FROM scan WHERE view_token_hash = ?', [sha256(token)]);
  if (!scan || scan.viewed_at || Date.now() - new Date(scan.at).getTime() > VIEW_TTL_MS) throw tapAgain();
  const upd = await q('UPDATE scan SET viewed_at = NOW(3) WHERE id = ? AND viewed_at IS NULL', [scan.id]);
  if (!upd.affectedRows) throw tapAgain();

  let client = null, product = null, tag = null;
  let settings = { show_warranty_button: false, show_tap_count: false };
  const genuine = scan.result === 'genuine' && scan.tag_id;
  if (genuine) {
    const row = await one(
      `SELECT c.id AS client_id, c.name AS client_name, c.theme_color, c.support_whatsapp, c.logo_data IS NOT NULL AS has_logo,
              p.id AS product_id, p.name AS product_name, p.sku, t.serial, t.taps, t.first_tap_at, b.code AS batch_code,
              cs.show_warranty_button, cs.show_tap_count
       FROM tag t JOIN batch b ON b.id = t.batch_id JOIN product p ON p.id = b.product_id JOIN client c ON c.id = t.client_id
       LEFT JOIN client_settings cs ON cs.client_id = c.id WHERE t.id = ?`, [scan.tag_id]);
    if (row) {
      client = {
        name: row.client_name, theme_color: row.theme_color,
        logo_url: row.has_logo ? `/public/api/logo/${row.client_id}` : null, support_whatsapp: row.support_whatsapp,
      };
      const details = await q('SELECT label, value FROM product_detail WHERE product_id = ? ORDER BY position, id', [row.product_id]);
      product = { name: row.product_name, sku: row.sku, details };
      tag = { serial: row.serial, batch_code: row.batch_code, taps: row.taps, first_tap_at: iso(row.first_tap_at) };
      settings = { show_warranty_button: row.show_warranty_button == null ? true : !!row.show_warranty_button, show_tap_count: row.show_tap_count == null ? true : !!row.show_tap_count };
    }
  }

  const form_token = randomToken();
  await q(`INSERT INTO form_token (token_hash, scan_id, client_id, tag_id, expires_at) VALUES (?,?,?,?, DATE_ADD(NOW(3), INTERVAL ${FORM_TTL_MIN} MINUTE))`,
    [sha256(form_token), scan.id, scan.client_id, scan.tag_id]);

  res.json({
    result: scan.result, at: iso(scan.at), reference: reference(scan.view_token_hash),
    client, product, tag, settings, form_token,
  });
});

async function loadForm(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  return one(
    `SELECT f.*, s.result FROM form_token f JOIN scan s ON s.id = f.scan_id WHERE f.token_hash = ? AND f.expires_at > NOW(3)`,
    [sha256(token)]);
}
const formExpired = () => new HttpError(410, 'gone', 'This page timed out. Tap the tag again to continue.');

router.post('/warranty', formLimit, async (req, res) => {
  const b = req.body || {};
  const f = await loadForm(b.form_token);
  if (!f || f.result !== 'genuine' || !f.tag_id) throw formExpired();
  const name = str(b.name, 120);
  const mobile = str(b.mobile, 20);
  const city = str(b.city, 80) || null;
  const shop = str(b.shop, 120) || null;
  const bought = str(b.bought_on, 10);
  const boughtOk = !bought || (/^\d{4}-\d{2}-\d{2}$/.test(bought) && !Number.isNaN(Date.parse(bought)) && new Date(bought) <= new Date());
  check([
    [name, 'name', 'Enter your name'],
    [mobile, 'mobile', 'Enter your mobile number'],
    [MOBILE_RE.test(mobile), 'mobile', 'Enter your mobile number'],
    [boughtOk, 'bought_on', 'Choose the date you bought it'],
    [b.consent === true, 'consent', 'Tick the box to agree'],
  ]);
  const serial = await tx(async ({ q: tq, one: tone }) => {
    const t = await tone('SELECT id, serial FROM tag WHERE id = ? FOR UPDATE', [f.tag_id]);
    if (await tone('SELECT id FROM warranty WHERE tag_id = ?', [t.id])) throw conflict('This product already has a warranty registration.');
    await tq('INSERT INTO warranty (client_id, tag_id, name, mobile, city, bought_on, shop) VALUES (?,?,?,?,?,?,?)',
      [f.client_id, t.id, name, mobile.replace(/[\s-]/g, ''), city, bought || null, shop]);
    return t.serial;
  });
  await clientAudit(req, {
    client_id: f.client_id, action: 'Warranty registered', module: 'tags', record: serial, summary: city ? `City: ${city}` : null,
    actor: { type: 'customer', id: null, name: 'Customer', role_label: null },
  });
  res.status(201).json({ ok: true });
});

router.post('/report', formLimit, async (req, res) => {
  const b = req.body || {};
  let f = null;
  if (b.form_token) {
    f = await loadForm(b.form_token);
    if (!f) throw formExpired();
  }
  const rawReason = str(b.reason, 60);
  const idx = Object.hasOwn(REASON_KEYS, rawReason) ? REASON_KEYS[rawReason] : REPORT_REASONS.indexOf(rawReason);
  const where_found = str(b.where_found, 255);
  const mobile = str(b.mobile, 20);
  check([
    [idx >= 0, 'reason', 'Choose what is wrong'],
    [where_found, 'where_found', 'Tell us where you found it'],
    [!mobile || MOBILE_RE.test(mobile), 'mobile', 'Enter your mobile number'],
  ]);
  const reason = REPORT_REASONS[idx];
  await q('INSERT INTO report (client_id, tag_id, scan_id, reason, where_found, mobile) VALUES (?,?,?,?,?,?)',
    [f?.client_id ?? null, f?.tag_id ?? null, f?.scan_id ?? null, reason, where_found, mobile ? mobile.replace(/[\s-]/g, '') : null]);
  if (f?.client_id) {
    const t = f.tag_id ? await one('SELECT serial FROM tag WHERE id = ?', [f.tag_id]) : null;
    await clientAudit(req, {
      client_id: f.client_id, action: 'Problem reported', module: 'scans', record: t?.serial ?? null, summary: `${reason} · ${where_found}`.slice(0, 500),
      actor: { type: 'customer', id: null, name: 'Customer', role_label: null },
    });
  }
  res.status(201).json({ ok: true });
});

router.get('/logo/:client_id', readLimit, async (req, res) => {
  const id = Number(req.params.client_id);
  const c = Number.isInteger(id) && id > 0 ? await one('SELECT logo_mime, logo_data FROM client WHERE id = ?', [id]) : null;
  if (!c?.logo_data || !c.logo_mime) throw notFound();
  const mime = String(c.logo_mime).toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/svg+xml'].includes(mime)) throw notFound();
  res.set('Content-Type', mime);
  res.set('Cache-Control', 'public, max-age=3600');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  if (mime === 'image/svg+xml') res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.send(Buffer.from(c.logo_data));
});

export default router;
