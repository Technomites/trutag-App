// HTTP helpers shared by every router. Express 5 forwards rejected promises to the error handler.
export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra; // e.g. { field: 'email', tries_left: 2 }
  }
}
export const bad = (field, message) => new HttpError(400, 'validation', message, { field });
export const conflict = (message, field) => new HttpError(409, 'conflict', message, field ? { field } : {});
export const notFound = (message = 'We couldn’t find that.') => new HttpError(404, 'not_found', message);
export const noAccess = (message = 'Your role doesn’t include this page.') => new HttpError(403, 'no_access', message);

/** Throws the first validation error in the exact { field, message } shape. rules: [[cond, field, message], ...] */
export function check(rules) {
  for (const [ok, field, message] of rules) if (!ok) throw bad(field, message);
}

export const str = (v, max = 255) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const isEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
export const normEmail = (v) => str(v, 190).toLowerCase();

/** IP and a short device label for audit rows. */
export function clientInfo(req) {
  const ua = String(req.get('user-agent') || '');
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /Electron/.test(ua) ? 'Station app' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { ip: req.ip || null, device: [browser, os].filter(Boolean).join(' on ') || null, ua: ua.slice(0, 255) };
}

/** Parse ?q, page, page_size, sort, dir, from, to. `sortable` maps API field -> SQL column. */
export function listParams(req, sortable = {}, defaultSort) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const page_size = Math.min(500, Math.max(1, parseInt(req.query.page_size, 10) || 25));
  const sortKey = Object.hasOwn(sortable, req.query.sort) ? req.query.sort : defaultSort;
  const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC';
  const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  return {
    q: str(req.query.q, 120),
    page, page_size, offset: (page - 1) * page_size,
    orderBy: sortKey ? `${sortable[sortKey]} ${dir}` : null,
    // Dates are Pakistan days: convert to UTC bounds (PKT = UTC+5, no DST).
    from: day(req.query.from) ? new Date(`${req.query.from}T00:00:00+05:00`) : null,
    to: day(req.query.to) ? new Date(`${req.query.to}T23:59:59.999+05:00`) : null,
    csv: req.query.format === 'csv',
  };
}

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** columns: [[header, row => value], ...] */
export function sendCsv(res, filename, columns, rows) {
  const lines = [columns.map((c) => csvCell(c[0])).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(c[1](r))).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + lines.join('\r\n'));
}

/** Cookie realms: non-GET requests must carry X-Requested-With: trutag (a cross-site form can't). */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') === 'trutag') return next();
  next(new HttpError(403, 'blocked', 'This request was blocked. Reload the page and try again.'));
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, ...err.extra } });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: { code: 'too_large', message: 'That file is too big.' } });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'validation', message: 'Something in the form isn’t right. Check it and try again.' } });
  }
  // Other client errors raised by Express or the body parser (bad %-escape in the URL, unsupported charset, aborted upload…).
  const st = Number(err?.status ?? err?.statusCode);
  if (Number.isInteger(st) && st >= 400 && st < 500) {
    return res.status(st).json({ error: { code: 'bad_request', message: 'That request couldn’t be read. Reload the page and try again.' } });
  }
  console.error(`[api] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: { code: 'server_error', message: 'Something went wrong on our side. Try again in a moment.' } });
}

export const COOKIE = {
  console: 'ts_console', consolePending: 'ts_console_pending',
  client: 'ts_client', clientPending: 'ts_client_pending',
};
export function cookieOpts(maxAgeMs) {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    ...(maxAgeMs ? { maxAge: maxAgeMs } : {}),
  };
}
/** Minimal cookie parser (no dependency). */
export function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    // A malformed %-escape in any cookie (ours or a third party's) must not turn every request into a 500.
    let v;
    try { v = decodeURIComponent(raw); } catch { v = raw; }
    out[part.slice(0, i).trim()] = v;
  }
  return out;
}
