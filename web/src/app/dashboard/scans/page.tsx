'use client';
/** X_Scans: every tap, newest first; filters result / batch / date (also from the URL); CSV. */
import Link from 'next/link';
import { Suspense } from 'react';
import { fmtDateTime } from '@/lib/format';
import { useList } from '@/lib/useList';
import { DataTable, DateInput, EmptyState, PageHeader, Pagination, Select, Spinner, Toolbar, countLine, type Column } from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { CsvButton, ResultPill, useOptions } from '../_data/signal-shared';
import { RESULT_OPTIONS, tapReasonLabel, type Batch, type Scan } from '../_data/signal-types';
import s from '../_data/signal.module.css';

export default function ScansPage() {
  return (
    <RequirePermission module="scans">
      <Suspense fallback={<div aria-busy="true"><Spinner size="lg" label="Loading scans" /></div>}>
        <ScansInner />
      </Suspense>
    </RequirePermission>
  );
}

function ScansInner() {
  const { can } = useMe();
  // Search, filters, sort and page live in the URL (?q=<serial>&from=…&to=… from Alerts → View scan, ?batch_id= from Batches).
  const list = useList<Scan>('/api/scans', {
    sort: 'at', dir: 'desc',
    filters: { result: '', batch_id: '', from: '', to: '' },
    urlState: true,
  });
  const batches = useOptions<Batch>('/api/batches', (b) => ({ value: String(b.id), label: `${b.code} · ${b.product_name}` }), { enabled: can('batches') });

  const canTags = can('tags');
  const columns: Column<Scan>[] = [
    { key: 'at', header: 'Time', sortable: true, nowrap: true, help: 'When the tap happened, in Pakistan time.', render: (r) => fmtDateTime(r.at) },
    {
      key: 'serial', header: 'Tag', sortable: true, nowrap: true, help: 'Serial of the tapped tag; Unknown tag means the link matched none of your tags.',
      render: (r) => r.serial
        ? (canTags ? <Link href={`/dashboard/tags/${encodeURIComponent(r.serial)}`}>{r.serial}</Link> : r.serial)
        : <span className={s.mutedText}>Unknown tag</span>,
    },
    { key: 'product_name', header: 'Product', render: (r) => r.product_name ? <span className={s.cellWrap}>{r.product_name}</span> : <span className={s.mutedText}>—</span> },
    { key: 'result', header: 'Result', sortable: true, nowrap: true, help: 'Whether the tag’s secret-key signature checked out on this tap.', render: (r) => <ResultPill result={r.result} /> },
    { key: 'detail', header: 'Detail', help: 'Why a tap failed, or the tag’s tap counter, which must go up on every genuine tap.', render: (r) => <span className={s.mutedText}>{(r.reason && tapReasonLabel(r.reason)) || (r.counter !== null && r.counter !== undefined ? `Counter ${r.counter}` : '—')}</span> },
    { key: 'key_batch_code', header: 'Key batch', nowrap: true, help: 'The set of secret keys the tapped tag was signed with.', render: (r) => r.key_batch_code || '—' },
    { key: 'where', header: 'Where', help: 'Rough city and country of the phone that tapped, if it could be worked out.', render: (r) => [r.city, r.country].filter(Boolean).join(', ') || <span className={s.mutedText}>Unknown</span> },
  ];

  return (
    <div className={s.page}>
      <PageHeader title="Scans" description="Every tap on every tag, newest first." />
      <DataTable<Scan>
        caption="Scans"
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Tag, detail or key batch' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            defaultOpen={list.activeCount > 0}
            count={list.loading && !list.items.length ? null : countLine(list.total, list.allTotal, list.filtered, ['scan', 'scans'])}
            actions={can('scans', 'export') ? <CsvButton path="/api/scans" query={list.query} fallbackName="scans.csv" tip="Downloads the scans matching your search and filters; the export is recorded in the audit log." /> : null}
            filters={
              <>
                <Select label="Result" value={list.filters.result} onValueChange={(v) => list.setFilter('result', v)} placeholder="Any" options={RESULT_OPTIONS} />
                {can('batches') ? <Select label="Batch" value={list.filters.batch_id} onValueChange={(v) => list.setFilter('batch_id', v)} placeholder="Any" options={batches.options} /> : null}
                <DateInput label="Scan date, from" value={list.filters.from} onValueChange={(v) => list.setFilter('from', v)} />
                <DateInput label="Scan date, to" value={list.filters.to} onValueChange={(v) => list.setFilter('to', v)} />
              </>
            }
          />
        }
        columns={columns}
        rows={list.items}
        rowKey={(r) => r.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load scans."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={<EmptyState title="No scans yet" icon="scans">Every tap on one of your tags shows here, newest first.</EmptyState>}
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="scans" />}
      />
    </div>
  );
}
