'use client';
/** X_Alerts: Open / Checked tabs, search + filters, checkbox bulk "Mark checked", single mark checked. */
import { useCallback, useEffect, useState } from 'react';
import { api, type ListResponse } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtDateTime, fmtNumber, isoDay } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Button, ButtonLink, ConfirmDialog, DateInput, EmptyState, ErrorState, NoResults, PageHeader, Pagination, Select, Skeleton, TabPanel, Tabs,
  Toolbar, countLine, useToast,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { CsvButton, ResultPill } from '../_data/signal-shared';
import { tapReasonLabel, type Alert } from '../_data/signal-types';
import s from '../_data/signal.module.css';

type TabId = 'open' | 'checked';
const DEFAULT_TITLE: Record<string, string> = {
  not_genuine: 'A link that no TRUTAG tag made',
  link_used: 'A tag link was opened again',
};

export default function AlertsPage() {
  return (
    <RequirePermission module="alerts">
      <AlertsInner />
    </RequirePermission>
  );
}

function AlertsInner() {
  const { can, setOpenAlerts } = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<TabId>('open');
  const [counts, setCounts] = useState<{ open: number | null; checked: number | null }>({ open: null, checked: null });
  const [selected, setSelected] = useState<number[]>([]);
  const [busyIds, setBusyIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [allBusy, setAllBusy] = useState(false);
  const canApprove = can('alerts', 'approve');

  const list = useList<Alert>('/api/alerts', {
    sort: 'at', dir: 'desc',
    params: { status: tab },
    filters: { type: '', from: '', to: '' },
    urlState: true,
  });
  const [askAll, setAskAll] = useState(false);

  const loadCounts = useCallback(async () => {
    try {
      // Every alerts list response carries `counts: {open, checked}` for the whole client.
      const r = await api<ListResponse<Alert> & { counts?: { open: number; checked: number } }>('/api/alerts', { query: { status: 'open', page: 1, page_size: 1 } });
      const open = r.counts?.open ?? r.total;
      setCounts({ open, checked: r.counts?.checked ?? null });
      setOpenAlerts(open);
    } catch { /* counts are a nicety; the list shows its own error */ }
  }, [setOpenAlerts]);
  useEffect(() => { void loadCounts(); }, [loadCounts]);
  useEffect(() => { setSelected([]); }, [tab, list.page]);

  const markChecked = async (ids: number[] | 'all') => {
    if (ids !== 'all' && !ids.length) return;
    const res = await api<{ ok: true; checked: number }>('/api/alerts/check', { method: 'POST', body: ids === 'all' ? { all: true } : { ids } });
    const n = res?.checked ?? (ids === 'all' ? 0 : ids.length);
    toast(n === 1 ? 'Alert marked as checked' : `${fmtNumber(n)} alerts marked as checked`);
    setSelected([]);
    list.reload();
    void loadCounts();
  };

  const markOne = async (id: number) => {
    setBusyIds((b) => [...b, id]);
    try { await markChecked([id]); }
    catch (e) { toast(messageOf(e)); }
    finally { setBusyIds((b) => b.filter((x) => x !== id)); }
  };
  const markSelected = async () => {
    setBulkBusy(true);
    try { await markChecked(selected); }
    catch (e) { toast(messageOf(e)); }
    finally { setBulkBusy(false); }
  };
  const markEvery = async () => {
    setAllBusy(true);
    try {
      await markChecked('all');
    } finally { setAllBusy(false); }
  };

  const items = list.items;
  const pageIds = items.map((a) => a.id);
  const allOn = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const someOn = selected.length > 0 && !allOn;
  const selectable = tab === 'open' && canApprove;

  const scanHref = (a: Alert) => {
    const day = isoDay(a.at);
    const q = new URLSearchParams({ from: day, to: day });
    if (a.serial) q.set('q', a.serial);
    else if (a.type) q.set('result', String(a.type));
    return `/dashboard/scans?${q.toString()}`;
  };

  const tabLabel = (id: TabId, label: string) => {
    const n = counts[id];
    return n === null ? label : `${label} · ${fmtNumber(n)}`;
  };

  let body;
  if (list.error && !list.loading) {
    body = <ErrorState title="We couldn’t load alerts." onRetry={list.retry}>{list.error.message}</ErrorState>;
  } else if (list.loading && !items.length) {
    body = (
      <div aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className={s.skelLine}><Skeleton width="45%" /><Skeleton width="30%" /></div>
        ))}
      </div>
    );
  } else if (!items.length) {
    body = list.filtered
      ? <NoResults onClear={list.clearAll} />
      : tab === 'open'
        ? <EmptyState title="No open alerts" icon="check-circle">Not genuine taps and reused links show here. Nothing needs a look right now.</EmptyState>
        : <EmptyState title="No checked alerts yet" icon="check-circle">Alerts you mark as checked move here, with who checked them and when.</EmptyState>;
  } else {
    body = (
      <ul className={s.alertList} aria-label={tab === 'open' ? 'Open alerts' : 'Checked alerts'}>
        {items.map((a) => {
          const title = tapReasonLabel(a.reason) || DEFAULT_TITLE[String(a.type)] || 'Needs a look';
          const meta = [
            a.serial ? `Tag ${a.serial}` : a.key_batch_code ? `Key batch ${a.key_batch_code}` : null,
            a.product_name,
            fmtDateTime(a.at),
          ].filter(Boolean).join(' · ');
          return (
            <li key={a.id} className={s.alertItem}>
              {selectable ? (
                <label className={s.checkHit}>
                  <input
                    type="checkbox"
                    className={s.checkBox}
                    checked={selected.includes(a.id)}
                    onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, a.id] : cur.filter((x) => x !== a.id)))}
                  />
                  <span className="visually-hidden">Select alert: {title}, {fmtDateTime(a.at)}</span>
                </label>
              ) : null}
              <div className={s.alertMain}>
                <div className={s.alertTitleRow}>
                  <ResultPill result={String(a.type)} />
                  <strong className={s.alertTitle}>{title}</strong>
                </div>
                <span className={s.alertMeta}>{meta}</span>
                {a.status === 'checked' ? (
                  <span className={s.alertMeta}>Checked{a.checked_by_name ? ` by ${a.checked_by_name}` : ''}{a.checked_at ? ` · ${fmtDateTime(a.checked_at)}` : ''}</span>
                ) : null}
              </div>
              <div className={s.alertActions}>
                {can('scans') ? <ButtonLink href={scanHref(a)} aria-label={`View scan for ${title}, ${fmtDateTime(a.at)}`} data-tip="Opens Scans filtered to this tag and day, so you can see the taps around it.">View scan</ButtonLink> : null}
                {a.status === 'open' && canApprove ? (
                  <Button
                    onClick={() => void markOne(a.id)}
                    loading={busyIds.includes(a.id)}
                    loadingText="Marking…"
                    aria-label={`Mark checked: ${title}, ${fmtDateTime(a.at)}`}
                    data-tip="Moves this alert to Checked, with your name and the time."
                  >
                    Mark checked
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  const content = (
    <div className={s.alertCard}>
      <Toolbar
        search={{ value: list.q, onChange: list.setQ, placeholder: 'Alert, key batch or tag' }}
        activeCount={list.activeCount}
        defaultOpen={list.activeCount > 0}
        onClearAll={list.clearAll}
        count={(list.loading && !items.length) || (list.error && !list.loading) ? null : countLine(list.total, list.allTotal, list.filtered, ['alert', 'alerts'])}
        actions={can('alerts', 'export') ? <CsvButton path="/api/alerts" query={list.query} fallbackName="alerts.csv" tip="Downloads the alerts in this tab matching your search and filters; the export is logged." /> : null}
        filters={
          <>
            <Select label="Type" tip="Not genuine: the tag failed the check. Link already used: an old link was opened again." value={list.filters.type} onValueChange={(v) => list.setFilter('type', v)} placeholder="Any" options={[{ value: 'not_genuine', label: 'Not genuine' }, { value: 'link_used', label: 'Link already used' }]} />
            <DateInput label="Date, from" value={list.filters.from} onValueChange={(v) => list.setFilter('from', v)} />
            <DateInput label="Date, to" value={list.filters.to} onValueChange={(v) => list.setFilter('to', v)} />
          </>
        }
      />
      {selectable && items.length > 0 ? (
        <div className={s.alertBulk}>
          <label className={s.checkAll}>
            <input
              type="checkbox"
              className={s.checkBox}
              checked={allOn}
              ref={(el) => { if (el) el.indeterminate = someOn; }}
              onChange={() => setSelected(allOn ? [] : pageIds)}
            />
            <span>{selected.length ? `${fmtNumber(selected.length)} selected` : 'Select all'}</span>
          </label>
          {selected.length ? (
            <Button variant="primary" onClick={() => void markSelected()} loading={bulkBusy} loadingText="Marking…" data-tip="Moves the selected alerts to Checked, with your name and the time.">Mark checked</Button>
          ) : null}
        </div>
      ) : null}
      <div aria-busy={list.loading || undefined}>{body}</div>
      {!list.error && items.length ? (
        <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="alerts" />
      ) : null}
    </div>
  );

  return (
    <div className={s.page}>
      <PageHeader
        title="Alerts"
        description="Things that need a person to look at them."
        actions={canApprove && tab === 'open' && (counts.open ?? 0) > 0 ? (
          <Button onClick={() => setAskAll(true)} loading={allBusy} loadingText="Marking…" data-tip="Moves every open alert to Checked, not just this page, e.g. once you know they were your tests.">Mark all checked</Button>
        ) : null}
      />
      <Tabs
        label="Alert status"
        value={tab}
        onValueChange={(id) => { setTab(id as TabId); list.setPage(1); }}
        items={[{ id: 'open', label: tabLabel('open', 'Open') }, { id: 'checked', label: tabLabel('checked', 'Checked') }]}
      />
      <TabPanel id="open" active={tab === 'open'}>{content}</TabPanel>
      <TabPanel id="checked" active={tab === 'checked'}>{content}</TabPanel>

      <ConfirmDialog
        open={askAll}
        onClose={() => setAskAll(false)}
        title={`Mark all ${counts.open !== null ? fmtNumber(counts.open) + ' ' : ''}open alerts as checked?`}
        confirmLabel="Mark all checked"
        busyLabel="Marking…"
        danger={false}
        onConfirm={markEvery}
      >
        Every open alert moves to Checked with your name and the time, not just the ones on this page. Do this once you know they were your own tests or have been dealt with.
      </ConfirmDialog>

    </div>
  );
}
