'use client';
/** Small pieces shared by the Signal pages (overview, products, batches, tags, scans, alerts, key batches). */
import { useEffect, useState, type ReactNode } from 'react';
import { api, downloadCsv, type Query } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtNumber } from '@/lib/format';
import { Button, StatusPill, useToast } from '@/ui';
import { RESULT_LABELS, unwrapItems } from './signal-types';
import s from './signal.module.css';

/** Result pill: Genuine / Not genuine / Link already used (text + colour). */
export function ResultPill({ result }: { result: string | null | undefined }) {
  return <StatusPill status={result}>{RESULT_LABELS[String(result)] ?? undefined}</StatusPill>;
}

/** Progress meter with a text value ("10/10", "10 of 10,000"). The bar is decorative. */
export function Meter({ value, max, label, tone = 'green' }: { value: number; max: number; label: ReactNode; tone?: 'green' | 'warning' }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <span className={s.meter}>
      <span className={s.meterTrack} aria-hidden="true">
        <span className={`${tone === 'warning' ? s.meterFillWarn : s.meterFill}${value > 0 ? ` ${s.meterFillSome}` : ''}`} style={{ width: `${pct}%` }} />
      </span>
      <span className={s.meterText}>{label}</span>
    </span>
  );
}

/** "Download CSV" for a list endpoint (server writes the "Exported …" audit entry). */
export function CsvButton({ path, query, fallbackName, label = 'Download CSV', tip }: { path: string; query: Query; fallbackName: string; label?: string; tip?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      icon="download"
      loading={busy}
      loadingText="Preparing…"
      data-tip={tip}
      onClick={async () => {
        setBusy(true);
        try { await downloadCsv(path, query, fallbackName); toast('CSV downloaded. The export itself is logged'); }
        catch (e) { toast(messageOf(e)); }
        finally { setBusy(false); }
      }}
    >
      {label}
    </Button>
  );
}

export interface Option { value: string; label: string }

/**
 * Loads select options from a list endpoint (products, batches, key batches).
 * `enabled=false` skips the call (e.g. the role can't view that module).
 */
export function useOptions<T>(path: string, toOption: (row: T) => Option, opts: { enabled?: boolean; query?: Query } = {}) {
  const [items, setItems] = useState<T[]>([]);
  const [options, setOptions] = useState<Option[]>([]);
  const [loading, setLoading] = useState(opts.enabled !== false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const enabled = opts.enabled !== false;
  const qKey = JSON.stringify(opts.query || {});
  useEffect(() => {
    if (!enabled) { setLoading(false); return; }
    const ctl = new AbortController();
    setLoading(true);
    setError(null);
    api(path, { query: { page: 1, page_size: 500, ...(JSON.parse(qKey) as Query) }, signal: ctl.signal })
      .then((res) => {
        const rows = unwrapItems<T>(res);
        setItems(rows);
        setOptions(rows.map(toOption));
        setLoading(false);
      })
      .catch((e) => {
        if ((e as Error)?.name === 'AbortError') return;
        setError(messageOf(e));
        setLoading(false);
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, enabled, qKey, tick]);
  return { items, options, loading, error, reload: () => setTick((t) => t + 1) };
}

/** Plain number cell (tabular). */
export const Num = ({ n }: { n: number | null | undefined }) => <span className="num">{fmtNumber(n ?? 0)}</span>;
