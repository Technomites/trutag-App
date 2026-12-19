'use client';
import { useState } from 'react';
import { downloadCsv } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtDate, fmtDateTime, fmtNumber, fmtTime } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Button, DataTable, DateInput, Drawer, EmptyState, KeyValue, PageHeader, Pagination, Select, Toolbar, countLine, useToast, type Column,
} from '@/ui';
import { useResource } from '../_components/useResource';
import { CONSOLE_API, type AuditEntry, type AuditFilters } from '../_components/types';
import s from '../_components/console.module.css';

const AREA_LABEL: Record<string, string> = {
  'sign-in': 'Sign-in', clients: 'Clients', industries: 'Industries', team: 'Team', stations: 'Stations', settings: 'Email settings', backups: 'Backups', profile: 'Profile',
};
const TARGET_LABEL: Record<string, string> = { client: 'Client', user: 'Client user', staff: 'Teammate', station: 'Station', industry: 'Industry', backup: 'Backup', settings: 'Settings' };
const areaLabel = (a: string) => AREA_LABEL[a] ?? (a ? a.charAt(0).toUpperCase() + a.slice(1) : '—');

export default function ConsoleAuditPage() {
  const toast = useToast();
  const list = useList<AuditEntry>(`${CONSOLE_API}/audit`, {
    sort: 'at', dir: 'desc', filters: { staff_id: '', action: '', area: '', from: '', to: '' },
  });
  const opts = useResource<AuditFilters>(`${CONSOLE_API}/audit/filters`);
  const [exporting, setExporting] = useState(false);
  const [open, setOpen] = useState<AuditEntry | null>(null);

  const columns: Column<AuditEntry>[] = [
    {
      // "When and where" in one cell (IP and device muted underneath) and the area under the action, so the table fits a
      // 1024px laptop without sideways scroll: 5 columns instead of 7. Date, time and IP each stay whole.
      key: 'at', header: 'When', sortable: true, className: s.fitCell,
      help: 'Date and time in Pakistan time, then the IP address and device it came from.',
      render: (r) => (
        <span className={s.who}>
          <span><span className="nowrap">{fmtDate(r.at)},</span> <span className="nowrap">{fmtTime(r.at, { seconds: false })}</span></span>
          <span className={s.whoSub}><span className="mono nowrap">{r.ip || '—'}</span>{r.device ? <> · {r.device}</> : null}</span>
        </span>
      ),
    },
    { key: 'staff_name', header: 'Who', className: s.fitCell, help: 'The staff member who did it. System means no staff member did it, like a scheduled backup.', render: (r) => r.staff_name || 'System' },
    {
      key: 'action', header: 'Action', className: s.colAction,
      help: 'What was done, and the part of the console it happened in. Click an entry to see all its details.',
      render: (r) => (
        <span className={s.who}>
          <button type="button" className={`link-button ${s.whoName} ${s.cellButton} ${s.anchor}`} onClick={(e) => { e.stopPropagation(); setOpen(r); }}>
            {r.action}<span className="visually-hidden">, show details</span>
          </button>
          <span className={s.whoSub}>{areaLabel(r.area)}</span>
        </span>
      ),
    },
    { key: 'detail', header: 'Detail', render: (r) => <span className={s.detailCell}>{r.detail || '—'}</span> },
  ];

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadCsv(`${CONSOLE_API}/audit`, list.query, 'console-audit.csv');
      toast(`${fmtNumber(list.total)} entries exported. The export itself is logged`);
      list.reload();
      opts.reload();
    } catch (e) {
      toast(messageOf(e));
    } finally {
      setExporting(false);
    }
  };

  const f = list.filters;
  const actions = opts.data?.actions ?? [];
  const areas = opts.data?.areas ?? Object.keys(AREA_LABEL);

  return (
    <div className={s.page}>
      <PageHeader
        title="Audit trail"
        description="Everything iinovon staff did in this console. Entries can’t be edited or deleted, by anyone."
        actions={<Button icon="download" data-tip="Downloads the entries matching your filters as a spreadsheet file. The export is logged." onClick={exportCsv} loading={exporting} loadingText="Exporting…" disabled={!list.total}>Export CSV</Button>}
      />
      <DataTable
        caption="Console audit trail"
        columns={columns}
        rows={list.items}
        rowKey={(r) => r.id}
        onRowClick={(r) => setOpen(r)}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load the audit trail."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={<EmptyState title="No entries yet" icon="audit">Every sign-in and change in this console is written here.</EmptyState>}
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Person, action or detail', label: 'Search the audit trail' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['entry', 'entries'])}
            filters={
              <>
                <Select label="Person" value={f.staff_id || ''} onValueChange={(v) => list.setFilter('staff_id', v)} placeholder="Any"
                  options={(opts.data?.people ?? []).map((p) => ({ value: String(p.id), label: p.name }))} />
                <Select label="Action" value={f.action || ''} onValueChange={(v) => list.setFilter('action', v)} placeholder="Any"
                  options={actions.map((a) => ({ value: a, label: a }))} />
                <Select label="Area" value={f.area || ''} onValueChange={(v) => list.setFilter('area', v)} placeholder="Any"
                  options={areas.map((a) => ({ value: a, label: areaLabel(a) }))} />
                <DateInput label="Date, from" value={f.from || ''} max={f.to || undefined} onValueChange={(v) => list.setFilter('from', v)} />
                <DateInput label="Date, to" value={f.to || ''} min={f.from || undefined} onValueChange={(v) => list.setFilter('to', v)} />
              </>
            }
          />
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="entries" />}
      />
      <Drawer open={!!open} onClose={() => setOpen(null)} title={open?.action ?? ''} description={open?.detail || undefined}>
        {open ? (
          <>
            <KeyValue
              items={[
                ['Who', open.staff_name || 'System'],
                ['When', `${fmtDateTime(open.at)} (Pakistan time)`],
                ['Area', areaLabel(open.area)],
                ['Record', open.target_type ? `${TARGET_LABEL[open.target_type] ?? open.target_type}${open.target_id != null ? ` #${open.target_id}` : ''}` : '—'],
                ['IP address', <span key="ip" className="mono">{open.ip || '—'}</span>],
                ['Device', open.device || '—'],
              ]}
            />
            <p className="caption muted">Entry {open.id} · can’t be edited or deleted</p>
          </>
        ) : null}
      </Drawer>
      <p className="caption muted">
        Actions done inside a client’s dashboard are also written to that client’s own audit trail, so the client sees them too.
      </p>
    </div>
  );
}
