'use client';
/**
 * List page state + fetching for CONTRACT list endpoints.
 *
 *   const list = useList<User>('/api/users', { sort: 'name', dir: 'asc', filters: { status: '' } });
 *   list.items, list.total, list.loading, list.error, list.retry()
 *   list.q / list.setQ (debounced 250 ms), list.filters / list.setFilter('status', 'active'), list.clearAll()
 *   list.sort / list.setSort(key, dir), list.page / list.setPage(n)
 *   list.filtered (search or a filter is active), list.activeCount, list.allTotal (unfiltered total, for "3 of 10 rows")
 *   list.query  → the current query object (pass to downloadCsv(path, list.query))
 *   list.reload() after a write.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type ApiError, type ListResponse, type Query } from './api';

export interface UseListOptions {
  pageSize?: number;
  sort?: string;
  dir?: 'asc' | 'desc';
  /** Initial filter values; keys are sent as query params. '' = not active. */
  filters?: Record<string, string>;
  /** Extra fixed params (not counted as filters). */
  params?: Query;
  /** Debounce for q (ms). */
  debounce?: number;
  /** Set false to wait (e.g. until permissions are known). */
  enabled?: boolean;
  /**
   * Keep search, filters, sort and page in the address bar (?q=…&status=…&sort=…&page=…), so a reload, the Back
   * button or a shared link shows the same list. Other query params on the page are left alone.
   */
  urlState?: boolean;
}

export function useList<T>(path: string, opts: UseListOptions = {}) {
  const pageSize = opts.pageSize ?? 25;
  const initialFilters = useRef(opts.filters || {});
  const [q, setQRaw] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>(initialFilters.current);
  const [sort, setSortState] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(opts.sort ? { key: opts.sort, dir: opts.dir || 'asc' } : null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [allTotal, setAllTotal] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const paramsKey = JSON.stringify(opts.params || {});
  const urlState = !!opts.urlState;
  const defaultSort = useRef(opts.sort ? { key: opts.sort, dir: opts.dir || 'asc' } : null);
  // With urlState, the first fetch waits until the address bar has been read (after mount, so SSR markup matches).
  const [ready, setReady] = useState(!urlState);

  useEffect(() => {
    if (!urlState) return;
    const sp = new URLSearchParams(window.location.search);
    const uq = sp.get('q');
    if (uq) { setQRaw(uq); setQDebounced(uq.trim()); }
    const keys = Object.keys(initialFilters.current);
    if (keys.some((k) => sp.has(k))) {
      setFilters((f) => { const out = { ...f }; for (const k of keys) if (sp.has(k)) out[k] = sp.get(k) ?? ''; return out; });
    }
    const us = sp.get('sort');
    if (us) setSortState({ key: us, dir: sp.get('dir') === 'asc' ? 'asc' : 'desc' });
    const up = parseInt(sp.get('page') || '', 10);
    if (up > 1) setPage(up);
    setReady(true);
  }, [urlState]);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), opts.debounce ?? 250);
    return () => clearTimeout(t);
  }, [q, opts.debounce]);

  const activeCount = Object.values(filters).filter((v) => v !== '' && v !== undefined && v !== null).length;
  const filtered = activeCount > 0 || qDebounced !== '';

  const query: Query = useMemo(() => ({
    ...(JSON.parse(paramsKey) as Query),
    q: qDebounced || undefined,
    page,
    page_size: pageSize,
    sort: sort?.key,
    dir: sort?.dir,
    ...filters,
  }), [paramsKey, qDebounced, page, pageSize, sort, filters]);

  // Mirror the list state into the address bar (replaceState: no new history entry per keystroke).
  useEffect(() => {
    if (!urlState || !ready) return;
    const sp = new URLSearchParams(window.location.search);
    const put = (k: string, v: string | null | undefined) => { if (v) sp.set(k, v); else sp.delete(k); };
    put('q', qDebounced);
    for (const [k, v] of Object.entries(filters)) put(k, v);
    const d = defaultSort.current;
    const isDefault = !sort || (d && sort.key === d.key && sort.dir === d.dir);
    put('sort', isDefault ? null : sort!.key);
    put('dir', isDefault ? null : sort!.dir);
    put('page', page > 1 ? String(page) : null);
    const next = sp.toString();
    if (next !== window.location.search.replace(/^\?/, '')) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${next ? `?${next}` : ''}${window.location.hash}`);
    }
  }, [urlState, ready, qDebounced, filters, sort, page]);

  useEffect(() => {
    if (opts.enabled === false || !ready) return;
    const ctl = new AbortController();
    setLoading(true);
    setError(null);
    api<ListResponse<T>>(path, { query, signal: ctl.signal })
      .then((res) => {
        setData(res);
        if (!filtered) setAllTotal(res.total);
        setLoading(false);
      })
      .catch((e) => {
        if ((e as Error)?.name === 'AbortError') return;
        setError(e as ApiError);
        setLoading(false);
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, query, tick, opts.enabled, ready]);

  const setQ = useCallback((v: string) => { setQRaw(v); setPage(1); }, []);
  const setFilter = useCallback((k: string, v: string) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); }, []);
  const clearAll = useCallback(() => {
    const cleared: Record<string, string> = {};
    for (const k of Object.keys(initialFilters.current)) cleared[k] = '';
    setFilters((f) => { const out = { ...cleared }; for (const k of Object.keys(f)) out[k] = ''; return out; });
    setQRaw(''); setQDebounced(''); setPage(1);
  }, []);
  const setSort = useCallback((key: string, dir: 'asc' | 'desc') => { setSortState({ key, dir }); setPage(1); }, []);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  return {
    items: data?.items ?? [],
    total: data?.total ?? 0,
    page, setPage, pageSize,
    loading, error, retry: reload, reload,
    q, setQ,
    filters, setFilter, setFilters, clearAll, activeCount, filtered,
    sort, setSort,
    allTotal,
    query,
    /** Set raw data (e.g. optimistic update). */
    setData,
  };
}
