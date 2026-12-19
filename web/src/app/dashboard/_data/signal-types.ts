/** Client dashboard "Signal" item types (CONTRACT.md · Client API) and small helpers. */

export type ScanResult = 'genuine' | 'not_genuine' | 'link_used';
export type Period = '7d' | '30d' | '90d';

export interface ProductDetail { label: string; value: string }
export interface Product {
  id: number;
  name: string;
  sku: string;
  gtin: string | null;
  /** The client's product category (see Product categories); null = No category. */
  category_id: number | null;
  /** That category's name. */
  category: string | null;
  url: string | null;
  details: ProductDetail[];
  tags: number;
  taps: number;
  batches: number;
  created_at: string;
}

export interface Batch {
  id: number;
  product_id: number;
  product_name: string;
  code: string;
  quantity: number;
  serial_prefix: string;
  /** Numbers of the first / last serial (1 → "IIN-000001"). */
  serial_from: number;
  serial_to: number;
  /** Full serials, e.g. "IIN-000001". */
  first_serial: string;
  last_serial: string;
  made_on: string;
  encoded: number;
  key_batch_code: string;
  key_batch_id: number;
  label_type: LabelType;
  created_at: string;
}

/** Extra fields on the GET /api/batches response (for the New batch form). */
export interface BatchListExtras {
  /** Next free serial number per prefix, e.g. { IIN: 11 }. */
  next_serial: Record<string, number>;
  products: Array<{ id: number; name: string; sku: string }>;
  key_batches: Array<{ id: number; code: string; label_type: LabelType; capacity: number; used: number; status: string }>;
}

export interface Warranty {
  name?: string;
  mobile?: string;
  city?: string | null;
  bought_on?: string | null;
  shop?: string | null;
  created_at?: string;
  registered_at?: string;
}

export interface Tag {
  serial: string;
  uid: string;
  status: string; // active | void
  batch_id: number;
  batch_code: string;
  product_id: number;
  product_name: string;
  key_batch_code?: string | null;
  voided_at?: string | null;
  encoded_at: string | null;
  taps: number;
  first_tap_at: string | null;
  last_tap_at: string | null;
  warranty: Warranty | null;
}

export interface Scan {
  id: number;
  at: string;
  serial: string | null;
  product_name: string | null;
  counter: number | null;
  result: ScanResult;
  reason: string | null;
  key_batch_code: string | null;
  city: string | null;
  country: string | null;
  batch_id?: number | null;
  /** Tag taps only: "Shown once, then neutral" | "Not opened". */
  page_shown?: string;
}

export interface Alert {
  id: number;
  at: string;
  type: ScanResult | string;
  status: 'open' | 'checked';
  serial: string | null;
  product_name: string | null;
  reason: string | null;
  checked_by_name: string | null;
  checked_at: string | null;
  key_batch_code: string | null;
  scan_id: number;
  counter: number | null;
}

export type LabelType = 'ntag424_plain' | 'ntag424_tagtamper';
export interface KeyBatch {
  id: number;
  code: string;
  label_type: LabelType;
  capacity: number;
  used: number;
  /** Stored status: active | full | retired. */
  status: string;
  /** Display state from the server: available | in_use | full | retired. */
  state?: 'available' | 'in_use' | 'full' | 'retired';
  created_at: string;
  created_by_name: string | null;
}

export interface Overview {
  kpis: {
    tags_in_use: number;
    batches: number;
    taps: number;
    genuine: number;
    not_genuine: number;
    link_used: number;
    last_not_genuine_at: string | null;
  };
  needs_a_look: { count: number; summary: string | null };
  live: Scan[];
}

export const RESULT_LABELS: Record<string, string> = {
  genuine: 'Genuine',
  not_genuine: 'Not genuine',
  link_used: 'Link already used',
};

/** Why a tap failed, as the server records it (lower-case codes), in plain words for people. */
export const TAP_REASON_LABELS: Record<string, string> = {
  'counter not higher than last seen': 'Repeated or old tap code',
  'link damaged': 'Tag link damaged',
  'unknown tag': 'Unknown tag',
  'unknown key batch': 'Unknown key batch',
  'signature failed': 'Tag signature check failed',
  'tag void': 'Voided tag tapped',
};

/** Human label for a tap failure reason. Unknown codes are shown with a capital first letter. */
export function tapReasonLabel(reason: string | null | undefined): string | null {
  const r = (reason ?? '').trim();
  if (!r) return null;
  return TAP_REASON_LABELS[r.toLowerCase()] ?? r.charAt(0).toUpperCase() + r.slice(1);
}

export const LABEL_TYPES: Record<LabelType, { short: string; long: string }> = {
  ntag424_plain: { short: 'Plain label', long: 'NTAG 424 DNA · plain label' },
  ntag424_tagtamper: { short: 'TagTamper seal loop', long: 'NTAG 424 DNA TagTamper · seal loop' },
};

export const RESULT_OPTIONS = [
  { value: 'not_genuine', label: 'Not genuine' },
  { value: 'genuine', label: 'Genuine' },
  { value: 'link_used', label: 'Link already used' },
];

/** Endpoints may return `{ item }` or the bare object. */
export function unwrapItem<T>(res: unknown): T {
  if (res && typeof res === 'object' && 'item' in (res as Record<string, unknown>)) return (res as { item: T }).item;
  return res as T;
}

/** Endpoints may return `{ items }` or a bare array. */
export function unwrapItems<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === 'object' && Array.isArray((res as { items?: unknown }).items)) return (res as { items: T[] }).items;
  return [];
}

/** 11 → "000011" */
export const pad6 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(6, '0');

/** Numeric part of a serial: "IIN-000060" → 60. */
export function serialNumber(serial: string | null | undefined): number {
  const m = /(\d+)\s*$/.exec(String(serial || ''));
  return m ? parseInt(m[1], 10) : 0;
}

/** Short serial range for a table cell: "IIN-000001 – 000010". */
export function serialRange(b: Pick<Batch, 'serial_from' | 'serial_to' | 'serial_prefix'> & Partial<Pick<Batch, 'first_serial'>>): string {
  const first = b.first_serial || `${b.serial_prefix}-${pad6(Number(b.serial_from))}`;
  return `${first} – ${pad6(Number(b.serial_to))}`;
}

/** Builds a CSV string from rows (first row = header). */
export function toCsv(rows: Array<Array<string | number | null | undefined>>): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
