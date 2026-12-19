// Encoding station API (/station/api). Desktop app, no cookies: station token header + operator bearer session.
// See CONTRACT.md "Station API" and design/docs/03 F12–F13, 09 "Keys and tags".
import { Router } from 'express';
import { q, one, tx } from '../db.js';
import { HttpError, bad, check, str, isEmail, normEmail, clientInfo, conflict, notFound } from '../lib/http.js';
import { sha256, verifyPassword, verifyTotp, decryptSecret } from '../lib/security.js';
import { createSession, loadSession, deleteSessionByToken } from '../lib/sessions.js';
import { consoleAudit, clientAudit } from '../lib/audit.js';
import { authLimiter, MSG, ghostLocked, ghostWrongTry } from '../lib/authflow.js';
import { tagKeys } from '../lib/kms.js';

const router = Router();

const REVOKED = 'This station was turned off by iinovon. Paste a new station token.';
const TOKEN_RE = /^stn_[A-Za-z0-9_-]{20,}$/;
const MAX_TRIES = 5;
const LOCK_MIN = 15;
const SEEN_THROTTLE_MS = 60_000;

export const serialOf = (prefix, n) => `${prefix}-${String(n).padStart(6, '0')}`;
const iso = (d) => (d ? new Date(d).toISOString() : null);

// ---------------------------------------------------------------- guards

async function findStation(token) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
  const s = await one('SELECT id, name, location, status, last_seen_at FROM station WHERE token_hash = ?', [sha256(token)]);
  return s && s.status === 'active' ? s : null;
}
async function touchStation(s) {
  if (!s.last_seen_at || Date.now() - new Date(s.last_seen_at).getTime() > SEEN_THROTTLE_MS) {
    await q('UPDATE station SET last_seen_at = NOW(3) WHERE id = ?', [s.id]);
  }
}

async function requireStation(req, _res, next) {
  const s = await findStation(req.get('x-station-token'));
  if (!s) throw new HttpError(403, 'station_revoked', REVOKED);
  await touchStation(s);
  req.station = s;
  next();
}

const bearer = (req) => {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.get('authorization') || ''));
  return m ? m[1] : null;
};

async function requireOperator(req, _res, next) {
  const s = await loadSession('station', bearer(req));
  if (!s) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  if (s.expired) throw new HttpError(401, 'session_expired', 'Your session ended. Sign in again.');
  if (s.station_id !== req.station.id) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  const staff = await one('SELECT id, name, email, role, status FROM staff WHERE id = ?', [s.staff_id]);
  if (!staff || staff.status !== 'active' || !['operator', 'super_admin'].includes(staff.role)) {
    throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
  }
  req.session = s;
  req.staff = staff;
  next();
}

// ---------------------------------------------------------------- connect / sign-in

router.post('/connect', authLimiter, async (req, res) => {
  const token = str(req.body?.token, 100);
  check([
    [token, 'token', 'Paste the token from the iinovon console'],
    [token.startsWith('stn_'), 'token', 'That isn’t a station token. It starts with stn_'],
  ]);
  const s = await findStation(token);
  if (!s) throw new HttpError(403, 'station_revoked', REVOKED);
  await touchStation(s);
  res.json({ station: { id: s.id, name: s.name, location: s.location } });
});

router.use(requireStation);

async function signInEvent(staff, email, result, req) {
  const { ip, device } = clientInfo(req);
  await q('INSERT INTO sign_in_event (realm, user_id, staff_id, email, result, ip, device) VALUES (?,?,?,?,?,?,?)',
    ['station', null, staff?.id ?? null, email, result, ip, device]);
}

// Wrong tries for unknown emails share the console's tracker (same response shape and pause, no enumeration).

async function wrongTry(req, staff, email, kind) {
  if (!staff) ghostWrongTry(`staff:${email}`);
  const n = staff.failed_logins + 1;
  if (n >= MAX_TRIES) {
    const until = new Date(Date.now() + LOCK_MIN * 60_000);
    await q('UPDATE staff SET failed_logins = 0, locked_until = ? WHERE id = ?', [until, staff.id]);
    await signInEvent(staff, email, 'locked', req);
    await consoleAudit(req, { staff, action: 'Sign-in paused', area: 'sign-in', detail: `5 wrong tries at station ${req.station.name}`, target_type: 'staff', target_id: staff.id });
    throw new HttpError(423, 'locked', MSG.locked, { locked_until: until.toISOString() });
  }
  await q('UPDATE staff SET failed_logins = ? WHERE id = ?', [n, staff.id]);
  await signInEvent(staff, email, kind === 'code' ? 'wrong_code' : 'wrong_password', req);
  if (kind === 'code') throw new HttpError(400, 'validation', MSG.wrongCode, { field: 'code' });
  throw new HttpError(401, 'invalid_credentials', MSG.invalid, n >= 3 ? { tries_left: MAX_TRIES - n } : {});
}

router.post('/sign-in', authLimiter, async (req, res) => {
  const email = normEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const code = str(req.body?.code, 20).replace(/\s+/g, '');
  check([
    [email, 'email', MSG.enterEmail],
    [isEmail(email), 'email', MSG.validEmail],
    [password, 'password', MSG.enterPassword],
  ]);
  const staff = await one('SELECT * FROM staff WHERE email = ?', [email]);
  if (!staff) ghostLocked(`staff:${email}`);
  if (staff?.locked_until && new Date(staff.locked_until) > new Date()) {
    await signInEvent(staff, email, 'locked', req);
    throw new HttpError(423, 'locked', MSG.locked, { locked_until: new Date(staff.locked_until).toISOString() });
  }
  const ok = await verifyPassword(password, staff?.password_hash ?? null);
  if (!ok) await wrongTry(req, staff, email, 'password');

  if (staff.status !== 'active' || !['operator', 'super_admin'].includes(staff.role)) {
    await signInEvent(staff, email, 'blocked', req);
    throw new HttpError(403, 'blocked', MSG.inactive);
  }
  if (staff.must_change_password) {
    await signInEvent(staff, email, 'blocked', req);
    throw new HttpError(403, 'change_password', 'Change your temporary password in the iinovon console first.');
  }
  // Super Admins sign in with email and password only (same as the console). Operators also give their 6-digit code.
  if (staff.role !== 'super_admin') {
    if (!staff.totp_secret_enc) {
      await signInEvent(staff, email, 'blocked', req);
      throw new HttpError(403, 'setup_2fa', 'Set up two-factor sign-in in the iinovon console first.');
    }
    check([[code, 'code', MSG.enterCode]]);
    let secret = null;
    try { secret = decryptSecret(staff.totp_secret_enc); } catch { secret = null; }
    if (!verifyTotp(secret, code)) await wrongTry(req, staff, email, 'code');
  }

  await q('UPDATE staff SET failed_logins = 0, locked_until = NULL, last_sign_in_at = NOW(3) WHERE id = ?', [staff.id]);
  const old = bearer(req);
  if (old) await deleteSessionByToken(old);
  const { token, expires } = await createSession(req, { realm: 'station', staff_id: staff.id, station_id: req.station.id, hours: 8 });
  await signInEvent(staff, email, 'ok', req);
  await consoleAudit(req, { staff, action: 'Signed in', area: 'sign-in', detail: `Signed in at station ${req.station.name}`, target_type: 'station', target_id: req.station.id });
  res.json({ session_token: token, expires_at: expires.toISOString(), operator: { id: staff.id, name: staff.name, email: staff.email } });
});

router.use(requireOperator);

router.post('/sign-out', async (req, res) => {
  await deleteSessionByToken(bearer(req));
  await consoleAudit(req, { staff: req.staff, action: 'Signed out', area: 'sign-in', detail: `Signed out at station ${req.station.name}`, target_type: 'station', target_id: req.station.id });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- batches

/** Lowest serial number in the batch range that has no tag and isn't reserved by another open run. */
async function nextFreeSerial(run, batch, { exceptRunId = null } = {}) {
  const used = new Set((await run('SELECT serial FROM tag WHERE batch_id = ?', [batch.id])).map((r) => r.serial));
  const held = await run(
    "SELECT reserved_serial FROM encode_run WHERE batch_id = ? AND status = 'open' AND reserved_serial IS NOT NULL AND id <> ?",
    [batch.id, exceptRunId ?? 0],
  );
  for (const r of held) used.add(r.reserved_serial);
  for (let n = batch.serial_from; n <= batch.serial_to; n++) {
    const s = serialOf(batch.serial_prefix, n);
    if (!used.has(s)) return s;
  }
  return null;
}

const BATCH_SQL = `
  SELECT b.id, b.client_id, c.name AS client_name, c.code AS client_code, b.code, p.name AS product_name,
         b.quantity, b.serial_prefix, b.serial_from, b.serial_to, kb.code AS key_batch_code,
         (SELECT COUNT(*) FROM tag t WHERE t.batch_id = b.id) AS encoded
  FROM batch b
  JOIN client c ON c.id = b.client_id
  JOIN product p ON p.id = b.product_id
  JOIN key_batch kb ON kb.id = b.key_batch_id`;

router.get('/batches', async (_req, res) => {
  const rows = await q(`${BATCH_SQL} WHERE c.status = 'active' ORDER BY c.name, b.code`);
  const items = [];
  for (const b of rows) {
    const encoded = Number(b.encoded);
    const left = b.quantity - encoded;
    if (left <= 0) continue;
    items.push({
      id: b.id, client_id: b.client_id, client_name: b.client_name, client_code: b.client_code, code: b.code,
      product_name: b.product_name, quantity: b.quantity, encoded, left, serial_prefix: b.serial_prefix,
      next_serial: await nextFreeSerial(q, b), key_batch_code: b.key_batch_code,
    });
  }
  res.json({ items });
});

// ---------------------------------------------------------------- runs

async function runView(id) {
  const r = await one(
    `SELECT r.*, c.name AS client_name, b.code AS batch_code, b.serial_prefix, b.serial_from, b.serial_to, b.quantity,
            p.name AS product_name, kb.code AS key_batch_code
     FROM encode_run r JOIN batch b ON b.id = r.batch_id JOIN client c ON c.id = r.client_id
     JOIN product p ON p.id = b.product_id JOIN key_batch kb ON kb.id = b.key_batch_id WHERE r.id = ?`, [id]);
  if (!r) return null;
  const next_serial = r.reserved_serial
    ?? (r.status === 'open' && r.saved < r.planned ? await nextFreeSerial(q, { id: r.batch_id, serial_prefix: r.serial_prefix, serial_from: r.serial_from, serial_to: r.serial_to }, { exceptRunId: r.id }) : null);
  return {
    id: r.id, batch_id: r.batch_id, client_name: r.client_name, batch_code: r.batch_code, product_name: r.product_name,
    key_batch_code: r.key_batch_code, planned: r.planned, saved: r.saved, set_aside: r.set_aside,
    left: Math.max(0, r.planned - r.saved), next_serial,
    serial_from: serialOf(r.serial_prefix, r.serial_from), serial_to: serialOf(r.serial_prefix, r.serial_to),
    status: r.status, started_at: iso(r.started_at), finished_at: iso(r.finished_at),
  };
}

async function loadRun(req) {
  const id = Number(req.params.id);
  const r = Number.isInteger(id) ? await one('SELECT * FROM encode_run WHERE id = ? AND station_id = ?', [id, req.station.id]) : null;
  if (!r) throw notFound('We couldn’t find that run.');
  if (r.status !== 'open') throw conflict('This run is finished. Start a new one.');
  return r;
}

/** Close a run: status finished + one client audit row with the counts. */
async function finishRun(req, runId) {
  const res = await q("UPDATE encode_run SET status = 'finished', finished_at = NOW(3), reserved_serial = NULL WHERE id = ? AND status = 'open'", [runId]);
  if (!res.affectedRows) return;
  const r = await one(
    `SELECT r.*, b.code AS batch_code, s.name AS station_name, st.name AS staff_name, st.role AS staff_role
     FROM encode_run r JOIN batch b ON b.id = r.batch_id JOIN station s ON s.id = r.station_id JOIN staff st ON st.id = r.staff_id WHERE r.id = ?`, [runId]);
  const summary = `${r.saved} saved, ${r.set_aside} set aside of ${r.planned} planned · station ${r.station_name}`;
  // req = null: a staff actor with a req would be mirrored to the console audit as "In client dashboard".
  await clientAudit(null, {
    client_id: r.client_id, action: 'Encoding run finished', module: 'tags', record: `Batch ${r.batch_code}`, summary,
    actor: { type: 'staff', id: r.staff_id, name: r.staff_name, role_label: r.staff_role === 'super_admin' ? 'iinovon Super Admin' : 'iinovon Operator' },
  });
  await consoleAudit(req, { staff: { id: r.staff_id, name: r.staff_name }, action: 'Encoding run finished', area: 'stations', detail: `Batch ${r.batch_code} · ${summary}`.slice(0, 500), target_type: 'station', target_id: r.station_id });
}

router.post('/runs', async (req, res) => {
  const batchId = Number(req.body?.batch_id);
  check([[Number.isInteger(batchId) && batchId > 0, 'batch_id', 'Choose a batch']]);
  const b = await one(`${BATCH_SQL} WHERE b.id = ? AND c.status = 'active'`, [batchId]);
  if (!b) throw bad('batch_id', 'Choose a batch');
  const left = b.quantity - Number(b.encoded);
  if (left <= 0) throw bad('batch_id', 'Choose a batch');
  const raw = req.body?.how_many;
  let planned = left;
  if (raw !== null && raw !== undefined && String(raw).trim() !== '') {
    const n = Number(String(raw).trim());
    if (!Number.isInteger(n) || n < 1 || n > left) throw bad('how_many', `Enter 1 to ${left}, or leave it empty for all left`);
    planned = n;
  }
  // One open run per station: finish older ones first.
  for (const old of await q("SELECT id FROM encode_run WHERE station_id = ? AND status = 'open'", [req.station.id])) await finishRun(req, old.id);
  const ins = await q('INSERT INTO encode_run (station_id, staff_id, client_id, batch_id, planned) VALUES (?,?,?,?,?)',
    [req.station.id, req.staff.id, b.client_id, b.id, planned]);
  res.status(201).json({ run: await runView(ins.insertId) });
});

router.get('/runs/:id', async (req, res) => {
  const id = Number(req.params.id);
  const r = Number.isInteger(id) ? await one('SELECT id FROM encode_run WHERE id = ? AND station_id = ?', [id, req.station.id]) : null;
  if (!r) throw notFound('We couldn’t find that run.');
  res.json({ run: await runView(id) });
});

router.post('/runs/:id/next', async (req, res) => {
  const run = await loadRun(req);
  if (run.reserved_serial) return res.json({ serial: run.reserved_serial });
  if (run.saved >= run.planned) throw conflict('This run is done. Finish it to see the summary.');
  const serial = await tx(async ({ q: tq, one: tone }) => {
    // Lock the batch row so two stations can't reserve the same serial.
    const b = await tone('SELECT id, serial_prefix, serial_from, serial_to FROM batch WHERE id = ? FOR UPDATE', [run.batch_id]);
    const s = await nextFreeSerial(tq, b, { exceptRunId: run.id });
    if (s) await tq('UPDATE encode_run SET reserved_serial = ? WHERE id = ?', [s, run.id]);
    return s;
  });
  if (!serial) throw conflict('Every tag in this batch is encoded.');
  res.json({ serial });
});

const UID_RE = /^[0-9A-F]{14}$/;

router.post('/runs/:id/keys', async (req, res) => {
  const run = await loadRun(req);
  const serial = str(req.body?.serial, 20);
  const uid = str(req.body?.uid, 20).toUpperCase();
  check([[serial, 'serial', 'Reserve a serial first'], [UID_RE.test(uid), 'uid', 'The reader sent a tag ID we can’t use. Set this tag aside.']]);
  const b = await one(
    `SELECT b.id, b.client_id, kb.id AS kb_id, kb.code AS kb_code, kb.capacity, kb.used, kb.status AS kb_status, kb.wrapped_root_key
     FROM batch b JOIN key_batch kb ON kb.id = b.key_batch_id WHERE b.id = ?`, [run.batch_id]);
  const { ip } = clientInfo(req);
  const log = (result, reason = null) => q(
    'INSERT INTO key_request (station_id, staff_id, client_id, key_batch_id, run_id, serial, uid, result, reason, ip) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [req.station.id, req.staff.id, b.client_id, b.kb_id, run.id, serial, uid, result, reason, ip]);

  if (!run.reserved_serial || serial !== run.reserved_serial) {
    await log('refused', 'serial not reserved');
    throw conflict('This serial isn’t reserved for this run. Get the next serial and try again.', 'serial');
  }
  if (await one('SELECT id FROM tag WHERE uid = ?', [uid])) {
    await log('refused', 'tag already encoded');
    throw conflict('This tag is already encoded.', 'uid');
  }
  if (b.kb_status !== 'active' || b.used >= b.capacity) {
    await log('refused', 'key batch full');
    throw conflict('This key batch is full. Ask the client to create a new key batch.');
  }
  const keys = await tagKeys(b.wrapped_root_key, uid);
  await log('released');
  const hex = (k) => Buffer.from(k).toString('hex');
  res.set('Cache-Control', 'no-store');
  res.json({
    keys: { k0: hex(keys.k0), k1: hex(keys.k1), k2: hex(keys.k2), k3: hex(keys.k3), k4: hex(keys.k4) },
    sdm: { base_url: `${(process.env.VERIFY_BASE_URL || 'http://localhost:3100').replace(/\/$/, '')}/t/${b.kb_code}`, key_batch_code: b.kb_code },
  });
});

router.post('/runs/:id/result', async (req, res) => {
  const run = await loadRun(req);
  const serial = str(req.body?.serial, 20);
  const uid = str(req.body?.uid, 20).toUpperCase() || null;
  const outcome = req.body?.outcome;
  const step = Number(req.body?.step);
  const reason = str(req.body?.reason, 255) || null;
  check([
    [['saved', 'set_aside'].includes(outcome), 'outcome', 'Say whether the tag was saved or set aside'],
    [Number.isInteger(step) && step >= 1 && step <= 6, 'step', 'Say which step the tag reached (1 to 6)'],
    [!uid || UID_RE.test(uid), 'uid', 'The reader sent a tag ID we can’t use. Set this tag aside.'],
  ]);
  if (!run.reserved_serial || serial !== run.reserved_serial) throw conflict('This serial isn’t reserved for this run.', 'serial');

  if (outcome === 'saved') {
    if (!uid) throw bad('uid', 'The reader sent a tag ID we can’t use. Set this tag aside.');
    const released = await one("SELECT id FROM key_request WHERE run_id = ? AND serial = ? AND uid = ? AND result = 'released' LIMIT 1", [run.id, serial, uid]);
    if (!released) throw conflict('Keys were never released for this tag. Set it aside.', 'uid');
    await tx(async ({ q: tq, one: tone }) => {
      const b = await tone('SELECT id, client_id, key_batch_id FROM batch WHERE id = ? FOR UPDATE', [run.batch_id]);
      if (await tone('SELECT id FROM tag WHERE uid = ? OR (client_id = ? AND serial = ?)', [uid, b.client_id, serial])) {
        throw conflict('This tag is already encoded.', 'uid');
      }
      await tq('INSERT INTO tag (client_id, batch_id, serial, uid, encoded_by, station_id) VALUES (?,?,?,?,?,?)',
        [b.client_id, b.id, serial, uid, req.staff.id, req.station.id]);
      await tq("UPDATE key_batch SET used = used + 1, status = IF(used >= capacity, 'full', status) WHERE id = ?", [b.key_batch_id]);
      await tq('INSERT INTO encode_event (run_id, serial, uid, outcome, step, reason) VALUES (?,?,?,?,?,?)', [run.id, serial, uid, 'saved', step, reason]);
      await tq('UPDATE encode_run SET saved = saved + 1, reserved_serial = NULL WHERE id = ?', [run.id]);
    });
  } else {
    // Set aside: nothing on the tag was kept, the serial stays reserved for the next tag (F13).
    await q('INSERT INTO encode_event (run_id, serial, uid, outcome, step, reason) VALUES (?,?,?,?,?,?)', [run.id, serial, uid, 'set_aside', step, reason]);
    await q('UPDATE encode_run SET set_aside = set_aside + 1 WHERE id = ?', [run.id]);
  }
  res.json({ run: await runView(run.id) });
});

router.post('/runs/:id/finish', async (req, res) => {
  const run = await loadRun(req);
  await finishRun(req, run.id);
  const log = await q('SELECT serial, uid, outcome, step, reason, at FROM encode_event WHERE run_id = ? ORDER BY id', [run.id]);
  res.json({ run: await runView(run.id), log: log.map((e) => ({ ...e, at: iso(e.at) })) });
});

export default router;
