'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, downloadCsv, type ListResponse } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtDateTime } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Button, ButtonLink, ConfirmDialog, DataTable, EmptyState, PageHeader, Pagination, RowMenu, Select, StatusPill, Toolbar,
  countLine, useToast, type Column, type RowKey,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { useUserActions } from '../_admin/UserActions';
import { UsersTabs } from '../_admin/UsersTabs';
import { STATUS_LABEL, type User, type UserStatus } from '../_admin/types';
import a from '../_admin/admin.module.css';

type UsersResponse = ListResponse<User> & { roles?: Array<{ id: number; name: string }> };
type Bulk = 'resend' | 'sign-out-all';

export default function UsersPage() {
  return (
    <RequirePermission module="users">
      <Users />
    </RequirePermission>
  );
}

function Users() {
  const { can } = useMe();
  const toast = useToast();
  const list = useList<User>('/api/users', { sort: 'name', dir: 'asc', filters: { role_id: '', status: '' } });
  const raw = list.items;
  const [roles, setRoles] = useState<Array<{ id: number; name: string }> | undefined>(undefined);
  const [selected, setSelected] = useState<RowKey[]>([]);
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const [exporting, setExporting] = useState(false);

  // Roles come back with the list (used by filters and "Change role").
  useEffect(() => {
    api<UsersResponse>('/api/users', { query: { page_size: 1 } }).then((r) => setRoles(r.roles ?? [])).catch(() => setRoles([]));
  }, []);

  const ua = useUserActions({
    roles,
    onDone: () => { list.reload(); },
    onGone: (u) => setSelected((s) => s.filter((k) => k !== u.id)),
  });

  const byId = new Map(raw.map((u) => [u.id, u]));
  const chosen = selected.map((k) => byId.get(Number(k))).filter(Boolean) as User[];
  const eligible = (b: Bulk) => chosen.filter((u) => (b === 'resend' ? u.status === 'invited' : u.status !== 'invited' && u.status !== 'deactivated'));
  const why: Record<Bulk, string> = { resend: 'not invited', 'sign-out-all': 'not signed in' };

  const openBulk = (b: Bulk) => {
    if (!eligible(b).length) { toast(`None of the selected users can be changed this way (${why[b]})`); return; }
    setBulk(b);
  };
  const runBulk = async () => {
    if (!bulk) return;
    const ok = eligible(bulk);
    const r = await api<{ done: number; skipped: Array<{ id: number; message: string }> }>('/api/users/bulk', { method: 'POST', body: { action: bulk, ids: ok.map((u) => u.id) } });
    const skip = chosen.length - ok.length + (r.skipped?.length ?? 0);
    toast(`${bulk === 'resend' ? 'Resent' : 'Signed out'} ${r.done} ${r.done === 1 ? 'user' : 'users'}${skip ? ` · ${skip} skipped` : ''}`);
    setSelected([]);
    list.reload();
  };

  const exportCsv = async (ids?: number[]) => {
    setExporting(true);
    try {
      await downloadCsv('/api/users', { ...list.query, ...(ids ? { ids: ids.join(',') } : {}) }, 'users.csv');
      toast(`Users exported. Passwords are never included`);
    } catch (e) { toast(messageOf(e)); }
    finally { setExporting(false); }
  };

  const columns: Column<User>[] = [
    {
      key: 'name', header: 'User', sortable: true,
      render: (u) => (
        <span className={a.userCell}>
          <Link href={`/dashboard/users/${u.id}`} className={a.userName}>
            {u.name}{u.me ? <span className={a.you}> (you)</span> : null}
          </Link>
          <span className={a.userEmail}>{u.email}</span>
        </span>
      ),
    },
    { key: 'role', header: 'Role', help: 'Decides what they can see and do. Set roles in the Roles tab.', render: (u) => <span className={u.status === 'deactivated' ? a.rowOff : undefined}>{u.role.name}</span> },
    { key: 'status', header: 'Status', sortable: true, help: 'Whether they can sign in. Hover a status to see what it means.', render: (u) => <StatusPill status={u.status} /> },
    { key: 'last_sign_in_at', header: 'Last sign-in', sortable: true, nowrap: true, help: 'When they last signed in, in Pakistan time.', render: (u) => (u.last_sign_in_at ? fmtDateTime(u.last_sign_in_at) : 'Never') },
  ];

  const counts = raw.reduce<Record<string, number>>((m, u) => { m[u.status] = (m[u.status] || 0) + 1; return m; }, {});
  const foot = `${raw.length} ${raw.length === 1 ? 'user' : 'users'}${list.total > raw.length ? ' on this page' : ''}${
    (['active', 'invited', 'suspended', 'locked', 'deactivated'] as UserStatus[]).filter((k) => counts[k]).map((k) => ` · ${counts[k]} ${STATUS_LABEL[k].toLowerCase()}`).join('')}`;

  const canExport = can('users', 'export');
  const canCreate = can('users', 'create');
  const canBulk = can('users', 'edit');

  return (
    <div className={a.page}>
      <PageHeader
        title="Users"
        description="People who can sign in to TRUTAG. Add, edit, activate, deactivate or delete them here."
        actions={
          <>
            {canExport ? <Button icon="download" onClick={() => void exportCsv()} loading={exporting} loadingText="Exporting…" data-tip="Downloads every user that matches your search and filters. Passwords are never included.">Export CSV</Button> : null}
            {canCreate ? <ButtonLink variant="primary" href="/dashboard/users/new" icon="plus">Add user</ButtonLink> : null}
          </>
        }
      />
      <UsersTabs value="users" />
      <DataTable<User>
        caption="Users"
        columns={columns}
        rows={raw}
        rowKey={(u) => u.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load the users."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        selectable={canBulk || canExport}
        selected={selected}
        onSelectedChange={setSelected}
        rowLabel={(u) => `Select ${u.name}`}
        bulkActions={
          <>
            {can('users', 'edit') ? <Button onClick={() => openBulk('sign-out-all')} data-tip="Ends their sessions on every device. Their passwords don’t change.">Sign out everywhere</Button> : null}
            {canExport ? <Button icon="download" onClick={() => void exportCsv(chosen.map((u) => u.id))}>Export selected</Button> : null}
          </>
        }
        rowMenu={(u) => {
          const items = ua.items(u);
          return items.length ? <RowMenu items={items} label={`Actions for ${u.name}`} /> : null;
        }}
        empty={
          <EmptyState
            title="It’s only you so far"
            icon="plus"
            action={canCreate ? <ButtonLink variant="primary" href="/dashboard/users/new">Add user</ButtonLink> : undefined}
          >
            Add the people who will manage products, check scans or handle alerts. You set their email and password.
          </EmptyState>
        }
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Name or email', label: 'Search users' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !raw.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['user', 'users'])}
            filters={
              <>
                <Select
                  label="Role"
                  value={list.filters.role_id}
                  onValueChange={(v) => list.setFilter('role_id', v)}
                  placeholder="Any"
                  options={(roles ?? []).map((r) => ({ value: String(r.id), label: r.name }))}
                />
                <Select
                  label="Status"
                  value={list.filters.status}
                  onValueChange={(v) => list.setFilter('status', v)}
                  placeholder="Any"
                  options={(Object.keys(STATUS_LABEL) as UserStatus[]).map((k) => ({ value: k, label: STATUS_LABEL[k] }))}
                />
              </>
            }
          />
        }
        footer={
          <>
            <p className={a.foot}>{foot}</p>
            <Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="users" />
          </>
        }
      />
      {ua.dialogs}
      <ConfirmDialog
        open={bulk !== null}
        onClose={() => setBulk(null)}
        title={bulk === 'resend' ? `Resend ${eligible('resend').length} invitations?` : `Sign out ${eligible('sign-out-all').length} users everywhere?`}
        confirmLabel={bulk === 'resend' ? 'Resend' : 'Sign out'}
        busyLabel={bulk === 'resend' ? 'Sending…' : 'Signing out…'}
        danger={bulk !== 'resend'}
        onConfirm={runBulk}
      >
        {bulk && chosen.length - eligible(bulk).length > 0
          ? `${chosen.length - eligible(bulk).length} selected ${chosen.length - eligible(bulk).length === 1 ? 'user is' : 'users are'} skipped (${why[bulk]}). `
          : ''}
        {bulk === 'resend' ? 'Each old link stops working. ' : 'Their passwords don’t change. '}Each change is logged.
      </ConfirmDialog>
    </div>
  );
}
