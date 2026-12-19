'use client';
import { useEffect, useState } from 'react';
import { api, downloadCsv, type ListResponse } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtDate, fmtDateTime, fmtTime } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Banner, Button, DataTable, DateInput, Drawer, EmptyState, InfoTip, KeyValue, PageHeader, Pagination, Select, StatusPill, Toolbar,
  countLine, useToast, type Column,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { areaLabel, type AuditEntry } from '../_admin/types';
import a from '../_admin/admin.module.css';

interface AuditFilters { actors: string[]; actions: string[]; modules: string[] }

export default function AuditPage() {
  return (
    <RequirePermission module="audit">
      <Audit />
    </RequirePermission>
  );
}

const RESULT_LABEL: Record<string, string> = { done: 'Done', blocked: 'Blocked', failed: 'Failed' };
const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function Audit() {
  const { can } = useMe();
  const toast = useToast();
  const list = useList<AuditEntry>('/api/audit', { sort: 'at', dir: 'desc', filters: { actor: '', action: '', module: '', result: '', from: '', to: '' } });
  const [opts, setOpts] = useState<AuditFilters>({ actors: [], actions: [], modules: [] });
  const [open, setOpen] = useState<AuditEntry | null>(null);
  const [exporting, setExporting] = useState(false);

  // Filter options (real names, actions and areas) come with the list response.
  useEffect(() => {
    api<ListResponse<AuditEntry> & { filters?: AuditFilters }>('/api/audit', { query: { page_size: 1 } })
      .then((r) => { if (r.filters) setOpts(r.filters); })
      .catch(() => {});
  }, []);
  // ?q= from "Full history in the audit trail" on User detail.
  const { setQ } = list;
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q');
    if (q) setQ(q);
  }, [setQ]);

  const badRange = !!(list.filters.from && list.filters.to && list.filters.from > list.filters.to);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadCsv('/api/audit', list.query, 'audit-trail.csv');
      toast('Entries exported. The export itself is logged');
    } catch (e) { toast(messageOf(e)); }
    finally { setExporting(false); }
  };

  const columns: Column<AuditEntry>[] = [
    {
      // "When and where" in one cell (IP and device muted underneath, like the role under the name) so the table fits a
      // 1024px laptop without sideways scroll. Date and time each stay whole; the time wraps only when the column is narrow.
      key: 'at', header: 'When', sortable: true, className: a.colTight, help: 'Date and time in Pakistan time, then the IP address and device it came from.',
      render: (r) => (
        <span className={a.who}>
          <span><span className="nowrap">{fmtDate(r.at)},</span> <span className="nowrap">{fmtTime(r.at, { seconds: false })}</span></span>
          <span className={a.whoRole}><span className="nowrap">{r.ip || '—'}</span>{r.device ? <> · {r.device}</> : null}</span>
        </span>
      ),
    },
    {
      key: 'actor_name', header: 'Who', className: a.colTight,
      render: (r) => (
        <span className={a.who}>
          <button type="button" className="link-button" onClick={() => setOpen(r)} aria-label={`Open entry: ${r.action} by ${r.actor_name}, ${fmtDateTime(r.at)}`}>
            {r.actor_name || 'Unknown'}
          </button>
          <span className={a.whoRole}>{r.actor_role_label || '—'}</span>
        </span>
      ),
    },
    {
      // The area sits under the action (like the role under the name) so the table fits a 1024px laptop without sideways scroll.
      key: 'action', header: 'Action', className: a.colTight,
      help: 'What was done, and the part of the dashboard it happened in (such as Products or Sign-in). A tag after it means the action was blocked or failed.',
      render: (r) => (
        <span className={a.who}>
          <span className={a.actionCell}>
            {r.action}
            {r.result && r.result !== 'done' ? <StatusPill status={r.result}>{RESULT_LABEL[r.result] ?? r.result}</StatusPill> : null}
          </span>
          <span className={a.whoRole}>{areaLabel(r.module)}</span>
        </span>
      ),
    },
    { key: 'record', header: 'Record', className: a.colRecord, render: (r) => r.record || '—' },
    { key: 'summary', header: 'Change', className: a.colTight, help: 'Short summary. Click the row to see each field’s before and after values.', render: (r) => <span className={a.summary} style={{ display: 'block' }}>{r.summary || '—'}</span> },
  ];

  return (
    <div className={a.page}>
      <PageHeader
        title="Audit trail"
        description="Every sign-in, change and export, with who, what, when and where."
        actions={can('audit', 'export') ? <Button icon="download" onClick={() => void exportCsv()} loading={exporting} loadingText="Exporting…" data-tip="Downloads the entries that match your filters. The export itself is logged too.">Export CSV</Button> : null}
      />
      <Banner tone="info">Read-only. Nobody can edit or delete entries, including Client admins and iinovon staff. <InfoTip label="Tamper-evident log" tip="Each entry is linked to the one before by a hash, so any change to past entries can be detected." /></Banner>
      <DataTable<AuditEntry>
        caption="Audit trail entries"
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
        empty={<EmptyState title="Nothing logged yet" icon="audit">Sign-ins, changes and exports show up here as they happen.</EmptyState>}
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Record, person or detail', label: 'Search the audit trail' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['entry', 'entries'])}
            filters={
              <div className={a.filtersGrid}>
                <Select label="Person" placeholder="Any" value={list.filters.actor} onValueChange={(v) => list.setFilter('actor', v)} options={opts.actors.map((x) => ({ value: x, label: x }))} />
                <Select label="Action" placeholder="Any" value={list.filters.action} onValueChange={(v) => list.setFilter('action', v)} options={opts.actions.map((x) => ({ value: x, label: x }))} />
                <Select label="Area" placeholder="Any" value={list.filters.module} onValueChange={(v) => list.setFilter('module', v)} options={opts.modules.map((x) => ({ value: x, label: areaLabel(x) }))} />
                <Select label="Result" tip="Done: it worked. Blocked: refused, e.g. no permission. Failed: tried but didn’t work." placeholder="Any" value={list.filters.result} onValueChange={(v) => list.setFilter('result', v)} options={Object.entries(RESULT_LABEL).map(([value, label]) => ({ value, label }))} />
                <DateInput label="Date, from" value={list.filters.from} max={list.filters.to || undefined} onValueChange={(v) => list.setFilter('from', v)} />
                <DateInput
                  label="Date, to"
                  value={list.filters.to}
                  min={list.filters.from || undefined}
                  onValueChange={(v) => list.setFilter('to', v)}
                  error={badRange ? 'Choose a date after the start date' : undefined}
                />
              </div>
            }
          />
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="entries" />}
      />
      <Drawer
        open={!!open}
        onClose={() => setOpen(null)}
        title={open ? `${open.action}${open.record ? ` · ${open.record}` : ''}` : ''}
        description={open?.summary || undefined}
      >
        {open ? (
          <>
            <KeyValue
              items={[
                ['Who', `${open.actor_name || 'Unknown'}${open.actor_role_label ? ` (${open.actor_role_label})` : ''}`],
                ['When', `${fmtDateTime(open.at)} (Pakistan time)`],
                ['Area', areaLabel(open.module)],
                ['Record', open.record || '—'],
                [<>Result <InfoTip label="Result" tip="Done: it worked. Blocked: refused, e.g. no permission. Failed: tried but didn’t work." /></>, RESULT_LABEL[open.result] ?? open.result],
                ['IP address', open.ip || '—'],
                ['Device', open.device || '—'],
              ]}
            />
            <h3 className={a.subhead}>What changed <InfoTip label="What changed" tip="Each field this action changed, with its value before and after." /></h3>
            {open.changes && open.changes.length ? (
              <div className={a.tableWrap}>
                <table className={a.ba}>
                  <caption className="visually-hidden">Before and after values</caption>
                  <thead><tr><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
                  <tbody>
                    {open.changes.map((c, i) => (
                      <tr key={i}>
                        <td>{show(c[0])}</td>
                        <td><span className={a.before}><span className="visually-hidden">Before: </span>{show(c[1])}</span></td>
                        <td><span className={a.after}><span className="visually-hidden">After: </span>{show(c[2])}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="muted">Nothing was changed by this action.</p>}
            <p className={a.entryId}>Entry AUD-{open.id} · can’t be edited or deleted</p>
          </>
        ) : null}
      </Drawer>
    </div>
  );
}
