'use client';
/** X_Tags: every encoded tag, newest first; filters; CSV; open a tag. */
import Link from 'next/link';
import { fmtDateTime } from '@/lib/format';
import { useList } from '@/lib/useList';
import { DataTable, DateInput, EmptyState, PageHeader, Pagination, Select, StatusPill, TextInput, Toolbar, countLine, type Column } from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { CsvButton, Num, useOptions } from '../_data/signal-shared';
import { type Batch, type Tag } from '../_data/signal-types';
import s from '../_data/signal.module.css';

export default function TagsPage() {
  return (
    <RequirePermission module="tags">
      <TagsInner />
    </RequirePermission>
  );
}

const tagHref = (t: Tag) => `/dashboard/tags/${encodeURIComponent(t.serial)}`;

function TagsInner() {
  const { can } = useMe();
  const list = useList<Tag>('/api/tags', {
    sort: 'encoded_at', dir: 'desc',
    filters: { batch_id: '', status: '', warranty: '', taps_min: '', from: '', to: '' },
    urlState: true,
  });
  const batches = useOptions<Batch>('/api/batches', (b) => ({ value: String(b.id), label: `${b.code} · ${b.product_name}` }), { enabled: can('batches') });

  const columns: Column<Tag>[] = [
    { key: 'serial', header: 'Serial', sortable: true, nowrap: true, help: 'The tag’s own number, from its batch range (PREFIX-000001…).', render: (t) => <Link href={tagHref(t)} className={s.strong}>{t.serial}</Link> },
    { key: 'uid', header: 'UID', nowrap: true, help: 'The chip’s unique hardware ID, recorded when the tag was encoded.', render: (t) => <span className={s.mono}>{t.uid || '—'}</span> },
    { key: 'batch_code', header: 'Batch', sortable: true, nowrap: true, help: 'The production run this tag belongs to.' },
    { key: 'product_name', header: 'Product', render: (t) => <span className={s.cellWrap}>{t.product_name}</span> },
    { key: 'status', header: 'Status', sortable: true, nowrap: true, help: 'Active tags show Genuine when tapped; a void tag never does.', render: (t) => <StatusPill status={t.status} /> },
    { key: 'taps', header: 'Taps', sortable: true, align: 'right', help: 'How many times this tag has been tapped, all time.', render: (t) => <Num n={t.taps} /> },
    { key: 'first_tap_at', header: 'First tap', sortable: true, nowrap: true, help: 'When the tag was first tapped, often when a customer first checked it. Pakistan time.', render: (t) => (t.first_tap_at ? fmtDateTime(t.first_tap_at) : <span className={s.mutedText}>Not tapped yet</span>) },
    { key: 'warranty', header: 'Warranty', nowrap: true, help: 'Whether a customer registered a warranty after a genuine tap.', render: (t) => (t.warranty ? <StatusPill tone="green">Registered</StatusPill> : <StatusPill tone="outline">None</StatusPill>) },
  ];

  return (
    <div className={s.page}>
      <PageHeader title="Tags" description="Every encoded tag, newest first." />
      <DataTable<Tag>
        caption="Tags"
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Serial or UID' }}
            activeCount={list.activeCount}
            defaultOpen={list.activeCount > 0}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? null : countLine(list.total, list.allTotal, list.filtered, ['tag', 'tags'])}
            actions={can('tags', 'export') ? <CsvButton path="/api/tags" query={list.query} fallbackName="tags.csv" tip="Downloads the tags matching your search and filters; the export is recorded in the audit log." /> : null}
            filters={
              <>
                {can('batches') ? <Select label="Batch" value={list.filters.batch_id} onValueChange={(v) => list.setFilter('batch_id', v)} placeholder="Any" options={batches.options} /> : null}
                <Select label="Status" value={list.filters.status} onValueChange={(v) => list.setFilter('status', v)} placeholder="Any" options={[{ value: 'active', label: 'Active' }, { value: 'void', label: 'Void' }]} />
                <Select label="Warranty" value={list.filters.warranty} onValueChange={(v) => list.setFilter('warranty', v)} placeholder="Any" options={[{ value: 'registered', label: 'Registered' }, { value: 'none', label: 'None' }]} />
                <TextInput label="Taps, at least" type="number" min={0} inputMode="numeric" placeholder="0" value={list.filters.taps_min} onValueChange={(v) => list.setFilter('taps_min', v)} />
                <DateInput label="First tap, from" tip="Filters by the date of each tag’s first tap, not its latest one." value={list.filters.from} onValueChange={(v) => list.setFilter('from', v)} />
                <DateInput label="First tap, to" value={list.filters.to} onValueChange={(v) => list.setFilter('to', v)} />
              </>
            }
          />
        }
        columns={columns}
        rows={list.items}
        rowKey={(t) => t.serial}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load tags."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        rowHref={tagHref}
        empty={<EmptyState title="No tags yet" icon="tags">Tags show here once iinovon encodes one of your batches at the encoding station.</EmptyState>}
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="tags" />}
      />
    </div>
  );
}
