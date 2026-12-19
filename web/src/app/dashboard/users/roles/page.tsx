'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, isApiError, type ItemResponse } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtNumber } from '@/lib/format';
import { useList } from '@/lib/useList';
import { ButtonLink, ConfirmDialog, DataTable, EmptyState, PageHeader, RowMenu, useToast, type Column, type MenuItem } from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import type { Module } from '@/lib/types';
import { SCOPE_LABEL, type Role } from '../../_admin/types';
import a from '../../_admin/admin.module.css';
import { UsersTabs } from '../../_admin/UsersTabs';

export default function RolesPage() {
  return (
    <RequirePermission module="roles">
      <Roles />
    </RequirePermission>
  );
}

function Roles() {
  const { can, isAdmin, me } = useMe();
  // Only a Client admin can copy a role that goes beyond their own access.
  const withinMine = (r: Role) => isAdmin || ((Object.keys(r.permissions ?? {}) as Module[]).every((m) => (r.permissions[m] ?? []).every((x) => can(m, x))) && !(r.scope === 'all' && me.scope === 'own'));
  const toast = useToast();
  const router = useRouter();
  const list = useList<Role>('/api/roles', { pageSize: 200 });
  const [del, setDel] = useState<Role | null>(null);

  const duplicate = async (r: Role) => {
    const body = { name: `${r.name} (copy)`.slice(0, 40), description: r.description, scope: r.scope, permissions: r.permissions };
    try {
      let res: ItemResponse<Role>;
      try { res = await api<ItemResponse<Role>>('/api/roles', { method: 'POST', body }); }
      catch (e) {
        if (!(isApiError(e) && e.field === 'name')) throw e;
        res = await api<ItemResponse<Role>>('/api/roles', { method: 'POST', body: { ...body, name: `${r.name} (copy ${Date.now() % 1000})`.slice(0, 40) } });
      }
      toast('Copy created. Rename it and adjust the permissions');
      router.push(`/dashboard/users/roles/${res.item.id}`);
    } catch (e) { toast(messageOf(e)); }
  };

  const columns: Column<Role>[] = [
    {
      key: 'name', header: 'Role', className: a.colRole,
      render: (r) => (
        <span className={a.roleName}>
          <Link href={`/dashboard/users/roles/${r.id}`} className={a.userName}>{r.name}</Link>
          {r.locked ? <span className={a.userEmail} data-tip="The Client admin role always has every permission, so it can’t be edited or deleted.">Can’t be changed</span> : r.mine ? <span className={a.userEmail}>Your role</span> : null}
        </span>
      ),
    },
    { key: 'description', header: 'Description', render: (r) => r.description || <span className="muted">—</span> },
    { key: 'scope', header: 'Data they see', help: 'All of this client’s records, or only the records they created themselves.', className: a.colTight, render: (r) => SCOPE_LABEL[r.scope] ?? r.scope },
    { key: 'users_count', header: 'Users', align: 'right', help: 'How many people have this role.', render: (r) => fmtNumber(r.users_count) },
    { key: 'type', header: 'Type', help: 'Built-in roles come with TRUTAG; custom roles are ones your team made.', nowrap: true, className: a.colTight, render: (r) => (r.builtin || r.locked ? 'Built-in' : 'Custom') },
  ];

  const menu = (r: Role) => {
    const builtin = r.builtin || r.locked;
    const items: MenuItem[] = [
      { label: r.locked || !can('roles', 'edit') ? 'View permissions' : 'Edit permissions', icon: (r.locked || !can('roles', 'edit') ? 'eye' : 'edit'), tip: r.locked || !can('roles', 'edit') ? 'See what this role can open and do.' : 'Choose what this role can open and do.', href: `/dashboard/users/roles/${r.id}` },
      {
        label: 'Duplicate', icon: 'copy', tip: 'Make a new custom role with the same permissions.', visible: can('roles', 'create'), disabled: !withinMine(r),
        reason: withinMine(r) ? undefined : 'This role has access your own role doesn’t, so only a Client admin can copy it.',
        onSelect: () => void duplicate(r),
      },
      {
        label: 'Delete role', icon: 'trash', tip: 'Removes this role for good.', danger: true, visible: can('roles', 'delete'),
        disabled: builtin || r.users_count > 0,
        reason: r.locked ? 'The Client admin role can’t be deleted.' : builtin ? 'Built-in roles can’t be deleted. Duplicate it to make your own.'
          : r.users_count > 0 ? 'People still have this role. Give them another role first.' : undefined,
        onSelect: () => setDel(r),
      },
    ];
    return <RowMenu label={`Actions for ${r.name}`} items={items} />;
  };

  return (
    <div className={a.page}>
      <PageHeader
        title="Roles"
        description="What each role can see and do. Every user has one role."
        actions={can('roles', 'create') ? <ButtonLink variant="primary" icon="plus" href="/dashboard/users/roles/new">New role</ButtonLink> : null}
      />
      <UsersTabs value="roles" />
      <DataTable<Role>
        caption="Roles"
        columns={columns}
        rows={list.items}
        rowKey={(r) => r.id}
        rowHref={(r) => `/dashboard/users/roles/${r.id}`}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load the roles."
        rowMenu={menu}
        empty={
          <EmptyState title="No roles yet" action={can('roles', 'create') ? <ButtonLink variant="primary" href="/dashboard/users/roles/new">New role</ButtonLink> : undefined}>
            Make a role, then give it to the people who need it.
          </EmptyState>
        }
      />
      <p className={a.ruleNote}>
        Rules: the Client admin role can’t be changed or deleted, the last Client admin can’t be removed, and nobody can add permissions to their own role.
      </p>
      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={`Delete the “${del?.name ?? ''}” role?`}
        confirmLabel="Delete role"
        busyLabel="Deleting…"
        onConfirm={async () => {
          await api(`/api/roles/${del!.id}`, { method: 'DELETE' });
          toast(`Role “${del!.name}” deleted`);
          list.reload();
        }}
      >
        Nobody has it, so nobody loses access. This can’t be undone.
      </ConfirmDialog>
    </div>
  );
}
