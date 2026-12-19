// Database backups: full backups (Super Admin: create, download, restore, schedule) and per-client data exports.
//
// Full backup file (.json.gz): { meta: { app, format, created_at, tables: { name: rowCount } }, columns: { table: { col: type } }, data: { table: [rows] } }
// Values: DATETIME → ISO string, BLOB → base64, JSON → as parsed. Restore converts them back using the live column types.
// Files live in BACKUP_DIR (default server/backups). Sessions and sign-in attempts in progress are never backed up.
// Optional: backup_settings.copy_dir, a folder on the server computer that also gets a copy of every new backup.
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { pool, q, one } from '../db.js';

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
const here = path.dirname(fileURLToPath(import.meta.url));
export const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || path.join(here, '..', '..', 'backups'));
const FORMAT = 1;

/** Never backed up (secrets in flight) and never touched by a restore. */
const SKIP_BACKUP = new Set(['session', 'auth_pending']);
/**
 * Backed up for reference, but a restore keeps the current rows: the backup history and schedule, and the append-only
 * logs (audit trails, sign-in attempts). A restore never rewrites history; it adds a "Database restored" entry instead.
 */
const KEEP_ON_RESTORE = new Set(['backup', 'backup_settings', 'audit', 'console_audit', 'sign_in_event']);

async function tableColumns() {
  const rows = await q(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS d FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION`);
  const out = {};
  for (const r of rows) (out[r.t] ??= {})[r.c] = r.d;
  return out;
}
const encode = (v) => (Buffer.isBuffer(v) ? v.toString('base64') : v instanceof Date ? v.toISOString() : v);
function decode(v, type) {
  if (v === null || v === undefined) return null;
  if (/blob|binary/.test(type)) return Buffer.from(v, 'base64');
  if (/date|time/.test(type) && type !== 'time') return new Date(v);
  if (type === 'json') return JSON.stringify(v);
  return v;
}
const safeName = (name) => /^[A-Za-z0-9._-]+\.json\.gz$/.test(name);
const stamp = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

/** Reads every table. Returns the gzipped file and its row counts. */
async function dumpAll() {
  const columns = await tableColumns();
  const data = {}, tables = {};
  for (const t of Object.keys(columns)) {
    if (SKIP_BACKUP.has(t)) continue;
    const rows = await q(`SELECT * FROM \`${t}\``);
    data[t] = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, encode(v)])));
    tables[t] = rows.length;
  }
  const meta = { app: 'trutag-signal', format: FORMAT, created_at: new Date().toISOString(), tables };
  return { buf: await gzip(Buffer.from(JSON.stringify({ meta, columns, data }))), tables };
}

/**
 * Takes a full backup and records it in the history.
 * kind: manual | scheduled | pre_restore. staff: { id, name } or null for the scheduler.
 */
export async function createBackup({ kind, staff = null, note = null }) {
  await mkdir(BACKUP_DIR, { recursive: true });
  const file = `trutag-${kind}-${stamp()}-${Math.random().toString(36).slice(2, 6)}.json.gz`;
  const r = await q("INSERT INTO backup (kind, status, file_name, note, created_at, created_by) VALUES (?, 'running', ?, ?, ?, ?)",
    [kind, file, note, new Date(), staff?.id ?? null]);
  try {
    const { buf, tables } = await dumpAll();
    await writeFile(path.join(BACKUP_DIR, file), buf);
    const rowsTotal = Object.values(tables).reduce((a, b) => a + b, 0);
    // The extra copy never fails the backup: the server copy is safe, so a failed copy is only a warning on the row.
    const warning = await copyToFolder(file);
    await q("UPDATE backup SET status = 'done', size_bytes = ?, table_count = ?, row_count = ?, error = ?, finished_at = ? WHERE id = ?",
      [buf.length, Object.keys(tables).length, rowsTotal, warning, new Date(), r.insertId]);
  } catch (e) {
    await q("UPDATE backup SET status = 'failed', error = ?, finished_at = ? WHERE id = ?", [String(e.message).slice(0, 255), new Date(), r.insertId]);
    throw e;
  }
  return backupItem(r.insertId);
}

/** Copies a finished backup into the schedule's copy_dir, if one is set. Returns a warning for the row, or null. */
async function copyToFolder(file) {
  const dir = (await one('SELECT copy_dir FROM backup_settings WHERE id = 1'))?.copy_dir;
  if (!dir) return null;
  try {
    await mkdir(dir, { recursive: true });
    await copyFile(path.join(BACKUP_DIR, file), path.join(dir, file));
    return null;
  } catch (e) {
    return `Saved on the server, but not copied to ${dir}: ${folderProblem(e)}`.slice(0, 255);
  }
}

/** Plain-English reason for a file system error on the copy folder. */
function folderProblem(e) {
  switch (e?.code) {
    case 'EACCES': case 'EPERM': return 'the server isn’t allowed to write there.';
    case 'ENOENT': return 'that drive or folder can’t be reached.';
    case 'ENOTDIR': case 'EEXIST': return 'part of that path is a file, not a folder.';
    case 'EROFS': return 'that drive is read-only.';
    case 'ENOSPC': return 'that drive is full.';
    case 'EBUSY': return 'the folder is in use. Try again.';
    default: return `the server couldn’t write there (${e?.code || e?.message || 'unknown error'}).`;
  }
}

export class CopyDirError extends Error {}
/**
 * Checks the "also save a copy to this folder" path and makes sure the server can write there.
 * Returns the normalised absolute path, or null when empty (copying off). Throws CopyDirError with a friendly message.
 */
export async function checkCopyDir(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return null;
  if (raw.length > 400) throw new CopyDirError('That path is too long. Use 400 characters or fewer.');
  if (/[\x00-\x1f]/.test(raw)) throw new CopyDirError('That path has characters a folder name can’t use.');
  const win = process.platform === 'win32';
  const absolute = win ? /^[A-Za-z]:[\\/]/.test(raw) || /^\\\\[^\\/]+[\\/][^\\/]+/.test(raw) : raw.startsWith('/');
  if (!absolute) throw new CopyDirError(win ? 'Enter the full path, starting with the drive, like D:\\Backups\\TRUTAG.' : 'Enter the full path, starting with /, like /var/backups/trutag.');
  if (raw.split(/[\\/]+/).some((part) => part === '..' || part === '.')) throw new CopyDirError('Enter the folder path directly, without . or .. in it.');
  if (win && /[<>"|?*]/.test(raw.replace(/^\\\\|^[A-Za-z]:/, ''))) throw new CopyDirError('Folder names can’t contain < > " | ? or *.');
  const dir = path.resolve(raw);
  const same = (a, b) => (win ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (same(dir, BACKUP_DIR)) throw new CopyDirError('That is the server’s own backup folder. Choose a different folder.');
  const probe = path.join(dir, `.trutag-write-test-${process.pid}-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(probe, 'ok');
    await rm(probe, { force: true });
  } catch (e) {
    await rm(probe, { force: true }).catch(() => {});
    const why = folderProblem(e);
    throw new CopyDirError(`The server can’t use that folder: ${why}`);
  }
  return dir;
}

export const BACKUP_COLS = `b.id, b.kind, b.status, b.file_name, b.size_bytes, b.table_count, b.row_count, b.note, b.error,
  b.created_at, b.finished_at, b.restored_at, s.name AS created_by_name`;
export async function backupItem(id) {
  return one(`SELECT ${BACKUP_COLS} FROM backup b LEFT JOIN staff s ON s.id = b.created_by WHERE b.id = ?`, [id]);
}
export async function backupFile(row) {
  if (!row || !safeName(row.file_name)) return null;
  const p = path.join(BACKUP_DIR, row.file_name);
  try { await stat(p); return p; } catch { return null; }
}
export async function deleteBackupFile(row) {
  if (row && safeName(row.file_name)) await rm(path.join(BACKUP_DIR, row.file_name), { force: true });
}

/** Stores an uploaded file after checking it is a TRUTAG backup. Returns the history row. */
export async function saveUploadedBackup(buf, staff, originalName) {
  const parsed = await parseBackup(buf); // throws on a bad file
  await mkdir(BACKUP_DIR, { recursive: true });
  const file = `trutag-uploaded-${stamp()}-${Math.random().toString(36).slice(2, 6)}.json.gz`;
  await writeFile(path.join(BACKUP_DIR, file), buf);
  const tables = parsed.meta.tables || {};
  const r = await q(
    `INSERT INTO backup (kind, status, file_name, size_bytes, table_count, row_count, note, created_at, finished_at, created_by)
     VALUES ('uploaded', 'done', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [file, buf.length, Object.keys(tables).length, Object.values(tables).reduce((a, b) => a + b, 0),
      `Uploaded ${String(originalName || 'file').slice(0, 80)} · taken ${parsed.meta.created_at}`, new Date(), new Date(), staff.id]);
  return backupItem(r.insertId);
}

export class BackupFileError extends Error {}
async function parseBackup(buf) {
  let parsed;
  // Capped so a crafted upload (gzip bomb) fails cleanly instead of exhausting memory; V8 can't hold a larger string anyway.
  try { parsed = JSON.parse((await gunzip(buf, { maxOutputLength: 512 * 1024 * 1024 })).toString('utf8')); } catch { throw new BackupFileError('This isn’t a TRUTAG backup file (.json.gz).'); }
  if (parsed?.meta?.app !== 'trutag-signal' || !parsed.data || typeof parsed.data !== 'object') throw new BackupFileError('This isn’t a TRUTAG backup file.');
  if (parsed.meta.format > FORMAT) throw new BackupFileError('This backup was made by a newer version of TRUTAG Signal.');
  return parsed;
}

/**
 * Replaces the data in every table with the backup's, in one transaction (all or nothing).
 * Columns missing from the backup get their default; tables missing from the backup are emptied.
 * KEEP_ON_RESTORE tables, sessions and pending sign-ins are left alone; all sessions are ended afterwards.
 */
export async function restoreBackup(row) {
  const p = await backupFile(row);
  if (!p) throw new BackupFileError('The backup file is missing from the server.');
  const parsed = await parseBackup(await readFile(p));
  const live = await tableColumns();
  const conn = await pool.getConnection();
  const counts = {};
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    await conn.beginTransaction();
    for (const [t, cols] of Object.entries(live)) {
      if (SKIP_BACKUP.has(t) || KEEP_ON_RESTORE.has(t)) continue;
      await conn.query(`DELETE FROM \`${t}\``);
      const rows = parsed.data[t] || [];
      if (!rows.length) { counts[t] = 0; continue; }
      const use = Object.keys(cols).filter((c) => Object.hasOwn(rows[0], c));
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500).map((r) => use.map((c) => decode(r[c], cols[c])));
        await conn.query(`INSERT INTO \`${t}\` (${use.map((c) => `\`${c}\``).join(', ')}) VALUES ?`, [chunk]);
      }
      counts[t] = rows.length;
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
    conn.release();
  }
  await q('DELETE FROM session');
  await q('DELETE FROM auth_pending');
  await q('UPDATE backup SET restored_at = ? WHERE id = ?', [new Date(), row.id]);
  return { tables: counts, taken_at: parsed.meta.created_at };
}

// ------------------------------------------------------------------ schedule
export const SCHEDULE_DEFAULTS = { enabled: 0, frequency: 'daily', weekday: 1, time_pk: '02:00', keep_last: 14, copy_dir: null };
export async function scheduleSettings() {
  const r = await one('SELECT enabled, frequency, weekday, time_pk, keep_last, copy_dir, last_run_at FROM backup_settings WHERE id = 1');
  return { ...SCHEDULE_DEFAULTS, last_run_at: null, ...(r ?? {}), enabled: !!(r?.enabled ?? 0) };
}

const PK_OFFSET_MS = 5 * 3600_000; // Pakistan time is UTC+5 all year
/** The most recent scheduled moment at or before `now` (UTC Date), or null if none yet this period. */
export function lastSlot(s, now = new Date()) {
  const [hh, mm] = String(s.time_pk).split(':').map(Number);
  const pk = new Date(now.getTime() + PK_OFFSET_MS); // fields in PK time via getUTC*
  const slot = Date.UTC(pk.getUTCFullYear(), pk.getUTCMonth(), pk.getUTCDate(), hh, mm) - PK_OFFSET_MS;
  let t = slot;
  if (s.frequency === 'weekly') {
    const back = (pk.getUTCDay() - Number(s.weekday) + 7) % 7;
    t = slot - back * 86_400_000;
    if (t > now.getTime()) t -= 7 * 86_400_000;
  } else if (t > now.getTime()) {
    t -= 86_400_000;
  }
  return new Date(t);
}
export function nextSlot(s, now = new Date()) {
  const step = (s.frequency === 'weekly' ? 7 : 1) * 86_400_000;
  return new Date(lastSlot(s, now).getTime() + step);
}

/** Deletes the oldest scheduled backups beyond keep_last (manual and uploaded backups are never removed here). */
async function prune(keep) {
  const old = await q(
    `SELECT id, file_name FROM backup WHERE kind = 'scheduled' AND status = 'done' ORDER BY created_at DESC, id DESC LIMIT 100000 OFFSET ?`, [keep]);
  for (const r of old) { await deleteBackupFile(r); await q('DELETE FROM backup WHERE id = ?', [r.id]); }
  return old.length;
}

let running = false;
/** Runs once a minute in the API process: takes the scheduled backup when its time has come. */
export async function scheduleTick(onDone) {
  if (running) return;
  running = true;
  try {
    const s = await scheduleSettings();
    if (!s.enabled) return;
    const due = lastSlot(s);
    // Only when the slot is newer than the last run and the settings existed by then (no instant run after switching on late).
    const settingsRow = await one('SELECT updated_at FROM backup_settings WHERE id = 1');
    if (s.last_run_at && new Date(s.last_run_at) >= due) return;
    if (settingsRow?.updated_at && new Date(settingsRow.updated_at) > due) return;
    await q('UPDATE backup_settings SET last_run_at = ? WHERE id = 1', [new Date()]);
    let item = null, error = null;
    try { item = await createBackup({ kind: 'scheduled' }); } catch (e) { error = e; }
    const removed = item ? await prune(s.keep_last) : 0;
    await onDone?.({ item, error, removed });
  } catch (e) {
    console.error('[backup] schedule check failed', e.message);
  } finally {
    running = false;
  }
}

// ------------------------------------------------------------------ client export (ZIP of CSV files)
/** Columns never given to a client: passwords, two-factor, tokens, keys, hash chains, logo bytes. */
const SECRET_COL = /password|totp|recovery|token_hash|wrapped|secret|kms_key|logo_data|row_hash|prev_hash/;
const CLIENT_TABLES = [
  ['client', 'id = ?'], ['client_settings', 'client_id = ?'], ['role', 'client_id = ?'],
  ['role_permission', 'role_id IN (SELECT id FROM role WHERE client_id = ?)'], ['user', 'client_id = ?'],
  ['product_category', 'client_id = ?'], ['product', 'client_id = ?'], ['product_detail', 'product_id IN (SELECT id FROM product WHERE client_id = ?)'],
  ['key_batch', 'client_id = ?'], ['batch', 'client_id = ?'], ['tag', 'client_id = ?'], ['scan', 'client_id = ?'],
  ['alert', 'client_id = ?'], ['warranty', 'client_id = ?'], ['report', 'client_id = ?'], ['encode_run', 'client_id = ?'],
  ['encode_event', 'run_id IN (SELECT id FROM encode_run WHERE client_id = ?)'], ['key_request', 'client_id = ?'], ['audit', 'client_id = ?'],
];
const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  let s = Buffer.isBuffer(v) ? v.toString('base64') : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula guard
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Builds the client's ZIP. Returns { buf, rows }. */
export async function clientExport(clientId) {
  const live = await tableColumns();
  const files = [];
  let total = 0;
  const counts = {};
  for (const [t, where] of CLIENT_TABLES) {
    if (!live[t]) continue;
    const cols = Object.keys(live[t]).filter((c) => !SECRET_COL.test(c));
    const rows = await q(`SELECT ${cols.map((c) => `\`${c}\``).join(', ')} FROM \`${t}\` WHERE ${where}`, [clientId]);
    const lines = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))];
    files.push({ name: `${t}.csv`, data: Buffer.from(`﻿${lines.join('\r\n')}\r\n`, 'utf8') });
    counts[t] = rows.length;
    total += rows.length;
  }
  files.unshift({
    name: 'README.txt',
    data: Buffer.from(`TRUTAG Signal data export\r\nMade ${new Date().toISOString()} (UTC)\r\n\r\nOne CSV file per kind of record. Passwords, sign-in secrets and tag keys are not included.\r\n\r\n${Object.entries(counts).map(([t, n]) => `${t}.csv: ${n} rows`).join('\r\n')}\r\n`),
  });
  return { buf: zip(files), rows: total };
}

/** Minimal ZIP writer (deflate), enough for a handful of CSV files. */
function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = zlib.deflateRawSync(f.data);
    const crc = zlib.crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26);
    parts.push(local, name, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(dosTime, 12); c.writeUInt16LE(dosDate, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}
