/**
 * Same-origin JSON client for the TRUTAG API (Next rewrites /api, /console/api, /public/api to the Node API).
 *
 *   const { items, total } = await api<ListResponse<Product>>('/api/products', { query: { q, page } });
 *   await api('/api/products', { method: 'POST', body: { name, sku } });
 *
 * Errors throw `ApiError` (status, code, message, field, extra) built from the CONTRACT error shape.
 * A 401 `session_expired` / `unauthenticated` on a console or dashboard page sends the browser to that
 * realm's sign-in with `?next=<current url>` (plus `&expired=1` for session_expired).
 */

export type QueryValue = string | number | boolean | null | undefined | Array<string | number>;
export type Query = Record<string, QueryValue>;

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
  /** Default true. Set false to handle 401 yourself (auth screens do). */
  redirectOn401?: boolean;
}

/** List endpoints: `{ items, total, page, page_size }`. */
export interface ListResponse<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
/** Standard list query params (CONTRACT "Lists"). Add module filters as extra keys. */
export interface ListQuery extends Query {
  q?: string;
  page?: number;
  page_size?: number;
  sort?: string;
  dir?: 'asc' | 'desc';
  from?: string;
  to?: string;
}
export interface ItemResponse<T> { item: T }
export interface OkResponse { ok: true }

export class ApiError extends Error {
  status: number;
  code: string;
  field?: string;
  extra: Record<string, unknown>;
  constructor(status: number, code: string, message: string, field?: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.field = field;
    this.extra = extra;
  }
}

export const NETWORK_MESSAGE = 'We couldn’t reach TRUTAG. Check your connection and try again.';
export const SERVER_MESSAGE = 'Something went wrong on our side. Try again in a moment.';

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

/** Builds `path?query` skipping empty values. Arrays become comma lists. */
export function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) { if (v.length) sp.set(k, v.join(',')); continue; }
    sp.set(k, String(v));
  }
  const s = sp.toString();
  if (!s) return path;
  return path + (path.includes('?') ? '&' : '?') + s;
}

/** Realm of the page the browser is on (used for 401 redirects). */
export function currentRealm(): 'console' | 'client' | 'public' {
  if (typeof window === 'undefined') return 'public';
  const p = window.location.pathname;
  if (p === '/console' || p.startsWith('/console/')) return 'console';
  if (p === '/dashboard' || p.startsWith('/dashboard/')) return 'client';
  return 'public';
}

export function signInUrl(realm: 'console' | 'client', opts: { next?: string; expired?: boolean } = {}): string {
  const base = realm === 'console' ? '/super-admin' : '/admin';
  const sp = new URLSearchParams();
  if (opts.next) sp.set('next', opts.next);
  if (opts.expired) sp.set('expired', '1');
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}

let redirecting = false;
function redirectToSignIn(code: string): boolean {
  if (typeof window === 'undefined' || redirecting) return redirecting;
  const realm = currentRealm();
  if (realm === 'public') return false;
  const p = window.location.pathname;
  if (p === '/super-admin') return false;
  redirecting = true;
  const next = p + window.location.search;
  window.location.assign(signInUrl(realm, { next, expired: code === 'session_expired' }));
  return true;
}

async function toError(res: Response): Promise<ApiError> {
  let data: unknown = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  const err = (data && typeof data === 'object' && 'error' in data ? (data as { error: Record<string, unknown> }).error : null) || {};
  const { code, message, field, ...extra } = err as { code?: string; message?: string; field?: string };
  return new ApiError(
    res.status,
    typeof code === 'string' ? code : res.status >= 500 ? 'server_error' : 'http_' + res.status,
    typeof message === 'string' && message ? message : SERVER_MESSAGE,
    typeof field === 'string' ? field : undefined,
    extra,
  );
}

async function request(path: string, opts: ApiOptions, accept: string): Promise<Response> {
  const method = opts.method || 'GET';
  const headers: Record<string, string> = { 'X-Requested-With': 'trutag', Accept: accept };
  let body: BodyInit | undefined;
  if (opts.body instanceof Blob && method !== 'GET') {
    // File upload: the raw bytes.
    headers['Content-Type'] = 'application/octet-stream';
    body = opts.body;
  } else if (opts.body !== undefined && method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(withQuery(path, opts.query), { method, headers, body, signal: opts.signal, credentials: 'same-origin', cache: 'no-store' });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError(0, 'network', NETWORK_MESSAGE);
  }
  if (!res.ok) {
    const err = await toError(res);
    if (res.status === 401 && (err.code === 'session_expired' || err.code === 'unauthenticated') && opts.redirectOn401 !== false) {
      // Navigation is under way: never settle, so the page doesn't flash an error state.
      if (redirectToSignIn(err.code)) return new Promise<Response>(() => {});
    }
    if (res.status === 403 && err.code === 'change_password' && opts.redirectOn401 !== false && currentRealm() !== 'public') {
      if (redirectToSignIn('unauthenticated')) return new Promise<Response>(() => {});
    }
    throw err;
  }
  return res;
}

export async function api<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const res = await request(path, opts, 'application/json');
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  // A proxy or error page can answer 200 with HTML: report it like a server error, never a raw SyntaxError.
  try { return JSON.parse(text) as T; } catch { throw new ApiError(res.status, 'server_error', SERVER_MESSAGE); }
}

/** Fetches `path?format=csv&...query` and saves it with the server's filename. */
export async function downloadCsv(path: string, query: Query = {}, fallbackName = 'export.csv'): Promise<void> {
  const res = await request(path, { query: { ...query, page: undefined, page_size: undefined, format: 'csv' } }, 'text/csv');
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(cd);
  const name = m ? decodeURIComponent(m[1] || m[2]) : fallbackName;
  saveBlob(blob, name);
}

/**
 * Fetches any file (GET, or POST with a JSON body) and saves it with the server's filename.
 * With `target` (from pickSaveFile) the bytes go into that file instead of the browser's downloads.
 */
export async function downloadFile(
  path: string, opts: Pick<ApiOptions, 'method' | 'body'> = {}, fallbackName = 'download', target?: FileSystemFileHandle,
): Promise<void> {
  const res = await request(path, opts, '*/*');
  const blob = await res.blob();
  if (target) return writeToHandle(target, blob);
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)|filename="?([^";]+)"?/i.exec(cd);
  saveBlob(blob, m ? decodeURIComponent(m[1] || m[2]) : fallbackName);
}

/* ---- Save location picker (File System Access API: Chrome and Edge; Firefox and Safari don't have it) */
export interface SaveFileType { description: string; accept: Record<string, `.${string}`[]> }
interface SaveFilePickerOptions { suggestedName?: string; types?: SaveFileType[]; excludeAcceptAllOption?: boolean; id?: string; startIn?: 'downloads' | 'documents' | 'desktop' }
type WindowWithSavePicker = Window & { showSaveFilePicker?: (options?: SaveFilePickerOptions) => Promise<FileSystemFileHandle> };

/** True when the browser can ask where to save a file. */
export function canPickSaveLocation(): boolean {
  return typeof window !== 'undefined' && typeof (window as WindowWithSavePicker).showSaveFilePicker === 'function' && window.isSecureContext;
}

/**
 * Opens the browser's Save dialog. Call it straight from a click, before any other await (browsers need the click).
 * Returns the chosen file, 'cancelled' when the person closes the dialog, or 'unsupported' when the browser can't ask
 * (then save with a normal download instead).
 */
export async function pickSaveFile(suggestedName: string, type?: SaveFileType): Promise<FileSystemFileHandle | 'cancelled' | 'unsupported'> {
  const picker = (window as WindowWithSavePicker).showSaveFilePicker;
  if (!picker || !canPickSaveLocation()) return 'unsupported';
  try {
    return await picker.call(window, { suggestedName, types: type ? [type] : undefined, id: 'trutag-save' });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return 'cancelled';
    return 'unsupported'; // e.g. blocked in a frame, or the click no longer counts: fall back to a download
  }
}

/** File name with this computer's date and time: stampedName('trutag-backup', '.json.gz') → trutag-backup-20261219-1418.json.gz */
export function stampedName(prefix: string, ext: `.${string}`, d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${ext}`;
}

/** Message for a failed save: API errors as the server words them; browser write errors in plain words. */
export function saveErrorMessage(e: unknown): string {
  if (isApiError(e)) return e.message || SERVER_MESSAGE;
  return 'Your browser couldn’t write the file there. Try another folder.';
}

/** Writes a Blob into a file chosen with pickSaveFile. */
export async function writeToHandle(handle: FileSystemFileHandle, blob: Blob): Promise<void> {
  const out = await handle.createWritable();
  try {
    await out.write(blob);
    await out.close();
  } catch (e) {
    await out.abort().catch(() => {});
    throw e;
  }
}

/** Saves a Blob as a file download. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Safe in-app redirect target from `?next=` (same-origin path only). */
export function safeNext(next: string | null | undefined, fallback: string, prefix?: string): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (prefix && !(next === prefix || next.startsWith(prefix + '/') || next.startsWith(prefix + '?'))) return fallback;
  return next;
}
