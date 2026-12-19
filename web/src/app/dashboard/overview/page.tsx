'use client';
/** X_Overview + X_AdminPhone: period switch, Needs a look, KPIs, live taps (refresh every 15 s). */
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ApiError } from '@/lib/api';
import { fmtDateTime, fmtNumber, fmtTime, plural } from '@/lib/format';
import {
  Button, ButtonLink, ConfirmDialog, DataTable, EmptyState, ErrorState, Icon, InfoTip, KpiCard, PageHeader, Segmented, Skeleton, Tip, useToast, type Column,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { ResultPill } from '../_data/signal-shared';
import { tapReasonLabel, type Overview, type Period, type Scan } from '../_data/signal-types';
import s from '../_data/signal.module.css';

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
];
const PERIOD_TEXT: Record<Period, string> = { '7d': 'last 7 days', '30d': 'last 30 days', '90d': 'last 90 days' };
const LIVE_MS = 15_000;

export default function OverviewPage() {
  return (
    <RequirePermission module="overview">
      <OverviewInner />
    </RequirePermission>
  );
}

function OverviewInner() {
  const { me, can, setOpenAlerts } = useMe();
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('30d');
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [checking, setChecking] = useState(false);
  const [askAll, setAskAll] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async (quiet = false) => {
    const id = ++reqId.current;
    if (!quiet) { setLoading(true); setError(null); }
    try {
      const res = await api<Overview>('/api/overview', { query: { period } });
      if (id !== reqId.current) return;
      setData(res);
      setError(null);
    } catch (e) {
      if (id !== reqId.current) return;
      if (!quiet) setError(e as ApiError);
    } finally {
      if (id === reqId.current && !quiet) setLoading(false);
    }
  }, [period]);

  useEffect(() => { void load(); }, [load]);

  // Live taps: refresh quietly every 15 s while the tab is visible.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, LIVE_MS);
    return () => clearInterval(t);
  }, [load]);

  const markAllChecked = async () => {
    setChecking(true);
    try {
      const res = await api<{ ok: true; checked: number }>('/api/alerts/check', { method: 'POST', body: { all: true } });
      const n = res?.checked ?? 0;
      setOpenAlerts(0);
      toast(n === 1 ? 'Alert marked as checked' : `${fmtNumber(n)} alerts marked as checked`);
      await load(true);
    } finally {
      setChecking(false);
    }
  };

  const k = data?.kpis;
  const needs = data?.needs_a_look;
  const canScans = can('scans');
  const canTags = can('tags');

  const columns: Column<Scan>[] = [
    { key: 'at', header: 'Time', nowrap: true, render: (r) => <span className="num" title={fmtDateTime(r.at)}>{fmtTime(r.at)}</span> },
    {
      key: 'serial', header: 'Tag', nowrap: true, help: 'Serial number of the tag; Unknown tag means the tap matched none of your tags.',
      render: (r) => r.serial
        ? (canTags ? <Link href={`/dashboard/tags/${encodeURIComponent(r.serial)}`}>{r.serial}</Link> : r.serial)
        : <span className={s.mutedText}>Unknown tag</span>,
    },
    { key: 'product', header: 'Product', render: (r) => <span className={s.cellWrap}>{r.product_name || (r.key_batch_code ? `Key batch ${r.key_batch_code}` : '—')}</span> },
    { key: 'count', header: 'Count', nowrap: true, help: 'The tag’s tap counter (it must go up every tap), or why the tap failed.', render: (r) => (r.result === 'genuine' && r.counter !== null ? `tap ${r.counter}` : (r.reason && tapReasonLabel(r.reason)) || (r.counter !== null ? `tap ${r.counter}` : '—')) },
    { key: 'result', header: 'Result', align: 'right', nowrap: true, help: 'Whether the tag’s secret-key signature checked out on this tap.', render: (r) => <ResultPill result={r.result} /> },
  ];

  const total = k ? k.genuine + k.not_genuine + k.link_used : 0;
  const split = k ? `${fmtNumber(k.genuine)} genuine, ${fmtNumber(k.not_genuine)} not genuine${k.link_used ? `, ${fmtNumber(k.link_used)} link already used` : ''}` : '';

  return (
    <div className={s.page}>
      <PageHeader
        title="Overview"
        description={`${me.client.name} · ${PERIOD_TEXT[period]}`}
        actions={
          <div className={s.headActions}>
            <Tip tip="Time window for the tap and not-genuine counts; tags in use always counts all time.">
              <Segmented label="Period" value={period} onValueChange={setPeriod} options={PERIODS} />
            </Tip>
            {can('batches', 'create') ? <ButtonLink href="/dashboard/batches?new=1" variant="primary" icon="plus" data-tip="Set up a new run of serials for a product, ready to be encoded at the Encoding Station.">New batch</ButtonLink> : null}
          </div>
        }
      />

      {error && !data ? (
        <ErrorState title="We couldn’t load the overview." onRetry={() => void load()}>{error.message}</ErrorState>
      ) : (
        <>
          {needs && needs.count > 0 ? (
            <section className={s.needs} aria-labelledby="needs-title">
              <span className={s.needsIcon}><Icon name="warning" size={20} strokeWidth={2} /></span>
              <div className={s.needsBody}>
                <h2 id="needs-title" className={s.needsTitle}>
                  Needs a look<span className={s.needsCount}>{fmtNumber(needs.count)}</span>
                  <InfoTip label="Needs a look" tip="Open alerts from not-genuine or link-already-used taps that nobody has marked checked yet." />
                </h2>
                <p className={s.mutedText}>
                  {needs.summary || `${plural(needs.count, 'alert')} need a person to look at them.`}
                </p>
              </div>
              <div className={s.needsActions}>
                {can('alerts', 'approve') ? (
                  <Button onClick={() => setAskAll(true)} loading={checking} loadingText="Marking…" data-tip="Marks every open alert as checked by you, e.g. once you know they were your own tests.">Mark all checked</Button>
                ) : null}
                {can('alerts') ? <ButtonLink href="/dashboard/alerts" variant="text">Open alerts</ButtonLink> : null}
              </div>
            </section>
          ) : null}

          <section aria-label="Totals" className={s.kpis3} aria-busy={loading && !data ? true : undefined}>
            {!k ? (
              [0, 1, 2].map((i) => (
                <div key={i} className={s.kpiSkel} aria-hidden="true">
                  <Skeleton width="40%" />
                  <Skeleton width="60%" />
                  <Skeleton width="30%" height={32} />
                </div>
              ))
            ) : (
              <>
                <KpiCard
                  label="Tags in use"
                  tip="Encoded tags that are active (not void), across all your batches, all time."
                  sub={plural(k.batches, 'batch', 'batches')}
                  value={fmtNumber(k.tags_in_use)}
                />
                <KpiCard label="Taps" tip="Every tap on your tags in the chosen period, split by result." sub={`${fmtNumber(k.genuine)} genuine`} value={fmtNumber(k.taps)}>
                  <div className={s.split} role="img" aria-label={total ? split : 'No taps yet'}>
                    {total ? (
                      <>
                        {k.genuine ? <span className={s.splitGenuine} style={{ flex: k.genuine }} /> : null}
                        {k.not_genuine ? <span className={s.splitNot} style={{ flex: k.not_genuine }} /> : null}
                        {k.link_used ? <span className={s.splitUsed} style={{ flex: k.link_used }} /> : null}
                      </>
                    ) : <span className={s.splitEmpty} />}
                  </div>
                  {total ? (
                    <p className={s.splitLegend} aria-hidden="true">
                      <span>{fmtNumber(k.genuine)} genuine</span>
                      <span>{fmtNumber(k.not_genuine)} not genuine</span>
                      {k.link_used ? <span>{fmtNumber(k.link_used)} link used</span> : null}
                    </p>
                  ) : null}
                </KpiCard>
                <KpiCard
                  label="Not genuine"
                  tip="Taps in the chosen period that failed the signature check; the time below is the latest ever."
                  sub={k.last_not_genuine_at ? fmtDateTime(k.last_not_genuine_at) : 'None in this period'}
                  value={fmtNumber(k.not_genuine)}
                  tone={k.not_genuine > 0 ? 'danger' : 'default'}
                />
              </>
            )}
          </section>

          <section aria-labelledby="live-title">
            <DataTable<Scan>
              caption="Live taps"
              toolbar={
                <div className={s.liveHead}>
                  <h2 id="live-title" className={`${s.h2} ${s.liveTitle}`}><span className={s.liveDot} aria-hidden="true" />Live taps<InfoTip label="Live taps" tip="Your 8 latest taps, refreshed every 15 seconds while this tab is open. Times are Pakistan time." /></h2>
                  {canScans ? <Link href="/dashboard/scans">All scans</Link> : null}
                </div>
              }
              columns={columns}
              rows={data?.live ?? []}
              rowKey={(r) => r.id}
              loading={loading && !data}
              skeletonRows={5}
              maxHeight="none"
              empty={
                <EmptyState title="No taps yet" icon="scans" as="h3">Taps show here as soon as a customer taps one of your tags.</EmptyState>
              }
            />
          </section>
        </>
      )}

      <ConfirmDialog
        open={askAll}
        onClose={() => setAskAll(false)}
        title={`Mark all ${needs?.count ? fmtNumber(needs.count) + ' ' : ''}open alerts as checked?`}
        confirmLabel="Mark all checked"
        busyLabel="Marking…"
        danger={false}
        onConfirm={markAllChecked}
      >
        Every open alert moves to Checked with your name and the time. Do this once you know they were your own tests or have been dealt with.
      </ConfirmDialog>
    </div>
  );
}
