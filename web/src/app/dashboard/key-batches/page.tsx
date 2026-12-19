'use client';
/** X_KeyBatches: one set of keys per production run (up to 10,000 tags). Keys never leave the server. */
import { fmtDate, fmtNumber } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  ButtonLink, DataTable, DateInput, EmptyState, Icon, InfoTip, PageHeader, Pagination, Select, StatusPill, Toolbar, countLine, type Column,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { CsvButton, Meter } from '../_data/signal-shared';
import { LABEL_TYPES, type KeyBatch } from '../_data/signal-types';
import s from '../_data/signal.module.css';

export default function KeyBatchesPage() {
  return (
    <RequirePermission module="key_batches">
      <KeyBatchesInner />
    </RequirePermission>
  );
}

function KeyBatchesInner() {
  const { can } = useMe();
  const canCreate = can('key_batches', 'create');
  const list = useList<KeyBatch>('/api/key-batches', { sort: 'created_at', dir: 'desc', filters: { label_type: '', status: '', from: '', to: '' } });

  const columns: Column<KeyBatch>[] = [
    { key: 'code', header: 'Code', sortable: true, nowrap: true, className: s.colFit, help: 'Short name of the key batch. It appears in every tag’s link.', render: (k) => <span className={s.strong}>{k.code}</span> },
    { key: 'label_type', header: 'Label type', sortable: true, className: s.colFit, help: 'Plain sticker label, or a TagTamper seal loop that shows when the pack was opened.', render: (k) => LABEL_TYPES[k.label_type]?.short ?? k.label_type },
    {
      key: 'used', header: 'Tags used', sortable: true, className: s.colMeter, help: 'Tags already given to batches from these keys, out of its capacity (up to 10,000).',
      render: (k) => <Meter value={k.used} max={k.capacity || 10000} tone={k.capacity && k.used / k.capacity >= 0.9 ? 'warning' : 'green'} label={`${fmtNumber(k.used)} of ${fmtNumber(k.capacity || 10000)}`} />,
    },
    { key: 'created_at', header: 'Created', sortable: true, nowrap: true, className: s.colFit, render: (k) => fmtDate(k.created_at) },
    { key: 'created_by_name', header: 'Created by', className: s.colFit, render: (k) => k.created_by_name || '—' },
    { key: 'status', header: 'Status', nowrap: true, sortable: true, className: s.colFit, help: 'Available: no tags yet. In use: has tags. Full: no room for more tags.', render: (k) => <StatusPill status={k.state ?? k.status} /> },
  ];

  return (
    <div className={s.page}>
      <PageHeader
        title={<>Key batches <InfoTip label="Key batches" tip="Secret keys that sign your tags so taps can be checked. The keys never leave the server." /></>}
        description="One set of keys per production run."
        actions={canCreate ? <ButtonLink href="/dashboard/key-batches/new" variant="primary" icon="plus">New key batch</ButtonLink> : null}
      />
      <DataTable<KeyBatch>
        caption="Key batches"
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Key batch code' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? null : countLine(list.total, list.allTotal, list.filtered, ['key batch', 'key batches'])}
            actions={can('key_batches', 'export') ? <CsvButton path="/api/key-batches" query={list.query} fallbackName="key-batches.csv" /> : null}
            filters={
              <>
                <Select
                  label="Label type" value={list.filters.label_type} onValueChange={(v) => list.setFilter('label_type', v)} placeholder="Any"
                  options={Object.entries(LABEL_TYPES).map(([value, l]) => ({ value, label: l.short }))}
                />
                <Select
                  label="Status" value={list.filters.status} onValueChange={(v) => list.setFilter('status', v)} placeholder="Any"
                  options={[{ value: 'available', label: 'Available' }, { value: 'in_use', label: 'In use' }, { value: 'full', label: 'Full' }, { value: 'retired', label: 'Retired' }]}
                />
                <DateInput label="Created, from" value={list.filters.from} onValueChange={(v) => list.setFilter('from', v)} />
                <DateInput label="Created, to" value={list.filters.to} onValueChange={(v) => list.setFilter('to', v)} />
              </>
            }
          />
        }
        columns={columns}
        rows={list.items}
        rowKey={(k) => k.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load key batches."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={
          <EmptyState
            title="No key batches yet"
            icon="key"
            action={canCreate ? <ButtonLink href="/dashboard/key-batches/new" variant="primary" icon="plus">New key batch</ButtonLink> : undefined}
          >
            A key batch holds the keys for one production run, up to 10,000 tags. You need one before you can make a batch.
          </EmptyState>
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="key batches" />}
      />
      <p className={s.note}>
        <span className={s.noteIcon}><Icon name="lock" size={18} strokeWidth={2} /></span>
        <span>Keys never leave the server and can’t be downloaded. The encoding station asks for one tag’s keys at a time, and iinovon logs every request.</span>
      </p>
    </div>
  );
}
