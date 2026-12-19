'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { messageOf } from '@/lib/forms';
import { fmtNumber } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  ButtonLink, DataTable, EmptyState, PageHeader, Pagination, RowMenu, Select, StatusPill, TextInput, Toolbar, countLine, useToast, type Column,
} from '@/ui';
import { ClientStatusDialog, DeleteClientDialog, EditClientDialog, openClientDashboard } from '../_components/ClientDialogs';
import { useIndustryOptions } from '../_components/useIndustries';
import { CONSOLE_API, type ClientRow } from '../_components/types';
import s from '../_components/console.module.css';

const PAGE = 50;
type MinKey = 'tags_min' | 'taps_min' | 'users_min';

export default function ClientsPage() {
  const toast = useToast();
  // Search, status and the "at least" filters all run on the server (GET /clients ?tags_min= &taps_min= &users_min=).
  const list = useList<ClientRow>(`${CONSOLE_API}/clients`, {
    pageSize: PAGE, sort: 'name', dir: 'asc', filters: { status: '', industry_id: '', tags_min: '', taps_min: '', users_min: '' },
  });
  const industries = useIndustryOptions();

  // /console/clients?industry_id=3 (linked from the Industries page) opens the list filtered to that industry.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('industry_id');
    if (id && /^\d+$/.test(id)) list.setFilter('industry_id', id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [editing, setEditing] = useState<ClientRow | null>(null);
  const [deleting, setDeleting] = useState<ClientRow | null>(null);
  const [statusFor, setStatusFor] = useState<ClientRow | null>(null);

  const openDash = async (c: ClientRow) => {
    toast(`Opening ${c.name}’s dashboard…`);
    try { await openClientDashboard(c.id); } catch (e) { toast(messageOf(e)); }
  };

  const columns: Column<ClientRow>[] = [
    {
      key: 'name', header: 'Brand', sortable: true,
      render: (c) => (
        <span className={s.who}>
          <Link href={`/console/clients/${c.id}`} className={s.whoName}>{c.name}</Link>
          {c.status !== 'active' ? <span><StatusPill status={c.status} tone="warning" /></span> : null}
        </span>
      ),
    },
    { key: 'code', header: 'Code', sortable: true, help: 'Short client code that starts every tag serial. It locks once tags exist.', nowrap: true, className: `mono ${s.fitCell}` },
    { key: 'industry', header: 'Industry', sortable: true, render: (c) => c.industry_name || '—' },
    { key: 'products', header: 'Products', sortable: true, align: 'right', className: 'num', render: (c) => fmtNumber(c.products) },
    { key: 'batches', header: 'Batches', sortable: true, help: 'Production batches the client has created for its products.', align: 'right', className: 'num', render: (c) => fmtNumber(c.batches) },
    { key: 'tags', header: 'Tags', sortable: true, help: 'All tags ever encoded for this client.', align: 'right', className: 'num', render: (c) => fmtNumber(c.tags) },
    { key: 'taps', header: 'Taps', sortable: true, help: 'Every phone tap on this client’s tags, since the start.', align: 'right', className: 'num', render: (c) => fmtNumber(c.taps) },
    { key: 'users', header: 'Users', sortable: true, help: 'Client dashboard users, not counting deactivated ones.', align: 'right', className: 'num', render: (c) => fmtNumber(c.users) },
  ];

  const atLeast = (k: MinKey, label: string) => (
    <TextInput label={label} type="number" min={0} inputMode="numeric" placeholder="0" value={list.filters[k] || ''}
      onValueChange={(x) => list.setFilter(k, x.replace(/\D/g, ''))} />
  );

  return (
    <div className={s.page}>
      <PageHeader
        title="Clients"
        description="Brands that use TRUTAG. Each one sees only its own products and scans."
        actions={<ButtonLink variant="primary" href="/console/clients/new" icon="plus">New client</ButtonLink>}
      />
      <DataTable
        caption="Clients"
        columns={columns}
        rows={list.items}
        rowKey={(c) => c.id}
        rowHref={(c) => `/console/clients/${c.id}`}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load clients."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={
          <EmptyState title="No clients yet" action={<ButtonLink variant="primary" href="/console/clients/new">Onboard your first client</ButtonLink>}>
            Each brand gets its own dashboard, theme and tag serials.
          </EmptyState>
        }
        rowMenu={(c) => (
          <RowMenu
            label={`Actions for ${c.name}`}
            items={[
              { label: 'Open dashboard', icon: 'external', tip: 'Sign in to this client’s dashboard with full access for 1 hour. Logged in both audit trails.', onSelect: () => openDash(c) },
              { label: 'Edit details', icon: 'edit', tip: 'Change the brand name, code, website, industry or status.', onSelect: () => setEditing(c) },
              c.status === 'active'
                ? { label: 'Pause client', icon: 'pause', tip: 'Stops sign-ins and encoding for this client. Nothing is deleted.', onSelect: () => setStatusFor(c) }
                : { label: 'Reactivate client', icon: 'play', tip: 'Lets its users sign in and stations encode again.', onSelect: () => setStatusFor(c) },
              { label: 'Delete client', icon: 'trash', danger: true, tip: 'Permanently remove this client. Only possible before any tags are encoded; you type its name to confirm.', onSelect: () => setDeleting(c) },
            ]}
          />
        )}
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Brand or code', label: 'Search clients' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['client', 'clients'])}
            filters={
              <>
                <Select label="Status" value={list.filters.status || ''} onValueChange={(v) => list.setFilter('status', v)} placeholder="Any"
                  options={[{ value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }]} />
                <Select label="Industry" value={list.filters.industry_id || ''} onValueChange={(v) => list.setFilter('industry_id', v)} placeholder="Any"
                  options={industries.options} />
                {atLeast('tags_min', 'Tags, at least')}
                {atLeast('taps_min', 'Taps, at least')}
                {atLeast('users_min', 'Users, at least')}
              </>
            }
          />
        }
        footer={list.total > PAGE ? <Pagination page={list.page} pageSize={PAGE} total={list.total} onPageChange={list.setPage} noun="clients" /> : undefined}
      />

      <EditClientDialog client={editing} open={!!editing} onClose={() => setEditing(null)} onSaved={() => list.reload()} />
      <ClientStatusDialog client={statusFor} onClose={() => setStatusFor(null)} onSaved={() => list.reload()} />
      <DeleteClientDialog client={deleting} open={!!deleting} onClose={() => setDeleting(null)} onDeleted={() => list.reload()} />
    </div>
  );
}
