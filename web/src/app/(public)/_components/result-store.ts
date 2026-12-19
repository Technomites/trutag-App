'use client';

// Once-only result handling for the customer pages.
//
// The API answers GET /public/api/result/:token exactly once; any later call is 410 {code:"tap_again"}.
// We keep that one payload in sessionStorage (this tab only) so the in-app Back from Help / Warranty /
// Report can show the result again (via /r/<token>?back=1). A fresh load of /r/<token> never reads the
// stored copy: it asks the API, which says 410, and the page shows the neutral "Tap again" content.

import { isToken } from './token';

export { isToken };

export type ResultKind = 'genuine' | 'not_genuine' | 'link_used';

export interface ResultPayload {
  result: ResultKind;
  at: string;
  /** Short customer-facing reference, e.g. "7F3K-2Q". */
  reference?: string;
  client: { name: string; theme_color: string | null; logo_url: string | null; support_whatsapp: string | null } | null;
  product: { name: string; sku: string; details: { label: string; value: string }[] } | null;
  tag: { serial: string; batch_code: string; taps: number; first_tap_at: string | null } | null;
  settings: { show_warranty_button: boolean; show_tap_count: boolean };
  /** Issued for every result; warranty needs a genuine one, report may link to any. */
  form_token: string | null;
}

export type FetchOutcome = { kind: 'ok'; payload: ResultPayload } | { kind: 'tap_again' } | { kind: 'error' };

const KEY = (token: string) => `trutag:result:${token}`;
const SENT_KEY = (token: string) => `trutag:warranty-sent:${token}`;

function safeGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    /* private mode / storage full: Back simply shows Tap again */
  }
}

export function readStored(token: string): ResultPayload | null {
  if (!isToken(token)) return null;
  const raw = safeGet(KEY(token));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ResultPayload;
    return parsed && typeof parsed.result === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function isPayload(v: unknown): v is ResultPayload {
  if (!v || typeof v !== 'object') return false;
  const r = (v as { result?: unknown }).result;
  return r === 'genuine' || r === 'not_genuine' || r === 'link_used';
}

// One request per token per page life. React Strict Mode runs effects twice in development; without this
// the second run would hit the API again and get 410.
const inflight = new Map<string, Promise<FetchOutcome>>();

export function fetchResultOnce(token: string): Promise<FetchOutcome> {
  if (!isToken(token)) return Promise.resolve({ kind: 'tap_again' });
  const existing = inflight.get(token);
  if (existing) return existing;
  const p = (async (): Promise<FetchOutcome> => {
    try {
      const res = await fetch(`/public/api/result/${encodeURIComponent(token)}`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (res.status === 410 || res.status === 404) return { kind: 'tap_again' };
      if (!res.ok) return { kind: 'error' };
      const data: unknown = await res.json();
      if (!isPayload(data)) return { kind: 'error' };
      safeSet(KEY(token), JSON.stringify(data));
      return { kind: 'ok', payload: data };
    } catch {
      return { kind: 'error' };
    }
  })();
  inflight.set(token, p);
  // A failed check (network, 429, 5xx) did not use up the link, so "Try again" may ask once more.
  void p.then((out) => { if (out.kind === 'error') inflight.delete(token); });
  return p;
}

/** What the warranty confirmation page shows (kept only in this tab). */
export interface WarrantySent {
  mobile: string;
}

export function storeWarrantySent(token: string, sent: WarrantySent): void {
  if (isToken(token)) safeSet(SENT_KEY(token), JSON.stringify(sent));
}

export function readWarrantySent(token: string): WarrantySent | null {
  if (!isToken(token)) return null;
  try {
    const raw = safeGet(SENT_KEY(token));
    return raw ? (JSON.parse(raw) as WarrantySent) : null;
  } catch {
    return null;
  }
}
