/**
 * Display formatting. All dates show in Pakistan time (Asia/Karachi, UTC+5, no DST) per docs/06:
 *   fmtDateTime('2026-12-16T09:59:00Z') → "16 Dec 2026, 14:59"
 *   fmtDate(...) → "16 Dec 2026"   fmtTime(...) → "14:59:00"   fmtNumber(12345) → "12,345"
 *   relative(iso) → "just now" | "3 min ago" | "2 h ago" | "yesterday" | "4 days ago" | "16 Dec 2026"
 * Every function returns "—" for null/invalid input.
 */

export const TIME_ZONE = 'Asia/Karachi';
export const DASH = '—';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type DateInput = string | number | Date | null | undefined;

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function toDate(v: DateInput): Date | null {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

interface Parts { y: number; m: number; d: number; hh: string; mm: string; ss: string }
function parts(d: Date): Parts {
  const p: Record<string, string> = {};
  for (const x of partsFmt.formatToParts(d)) p[x.type] = x.value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: p.hour === '24' ? '00' : p.hour, mm: p.minute, ss: p.second };
}

/** "16 Dec 2026, 14:59" */
export function fmtDateTime(v: DateInput): string {
  const d = toDate(v); if (!d) return DASH;
  const p = parts(d);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}, ${p.hh}:${p.mm}`;
}
/** "16 Dec 2026" */
export function fmtDate(v: DateInput): string {
  const d = toDate(v); if (!d) return DASH;
  const p = parts(d);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
}
/** "15:40:12" (pass { seconds: false } for "15:40") */
export function fmtTime(v: DateInput, opts: { seconds?: boolean } = {}): string {
  const d = toDate(v); if (!d) return DASH;
  const p = parts(d);
  return opts.seconds === false ? `${p.hh}:${p.mm}` : `${p.hh}:${p.mm}:${p.ss}`;
}
/** Pakistan calendar day as YYYY-MM-DD (for `from`/`to` filters and date inputs). */
export function isoDay(v: DateInput = new Date()): string {
  const d = toDate(v); if (!d) return '';
  const p = parts(d);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

const numFmt = new Intl.NumberFormat('en-US');
/** "12,345" */
export function fmtNumber(n: number | string | null | undefined, opts?: Intl.NumberFormatOptions): string {
  if (n === null || n === undefined || n === '') return DASH;
  const x = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(x)) return DASH;
  return opts ? new Intl.NumberFormat('en-US', opts).format(x) : numFmt.format(x);
}
/** "42%" from 0.42 */
export function fmtPercent(ratio: number | null | undefined, digits = 0): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return DASH;
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** Short relative time. Pass `now` for deterministic rendering. */
export function relative(v: DateInput, now: Date | number = Date.now()): string {
  const d = toDate(v); if (!d) return DASH;
  const nowMs = typeof now === 'number' ? now : now.getTime();
  const s = Math.round((nowMs - d.getTime()) / 1000);
  if (s < 0) return fmtDateTime(d);
  if (s < 45) return 'just now';
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  if (isoDay(nowMs - 86400_000) === isoDay(d)) return 'yesterday';
  const days = Math.round(h / 24);
  if (days < 7) return `${days} days ago`;
  return fmtDate(d);
}

/** "1 tag" / "3 tags" */
export function plural(n: number, one: string, many = one + 's'): string {
  return `${fmtNumber(n)} ${n === 1 ? one : many}`;
}

/** "HR" from "Huzaifa Rizwan" */
export function initials(name: string | null | undefined): string {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '?';
  return ((w[0][0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
