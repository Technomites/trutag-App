'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation } from '@/lib/forms';
import { fmtDate, fmtNumber, plural } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Banner, Button, ConfirmDialog, DataTable, Dialog, EmptyState, PageHeader, Pagination, RowMenu, TextInput, Textarea, Toolbar,
  countLine, useToast, type Column,
} from '@/ui';
import { CONSOLE_API, type Industry } from '../_components/types';
import s from '../_components/console.module.css';

export default function IndustriesPage() {
  const toast = useToast();
  const list = useList<Industry>(`${CONSOLE_API}/industries`, { sort: 'name', dir: 'asc', filters: {} });
  // null = closed, 'new' = add, an Industry = edit.
  const [editing, setEditing] = useState<Industry | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Industry | null>(null);

  const columns: Column<Industry>[] = [
    {
      key: 'name', header: 'Industry', sortable: true,
      render: (i) => (
        <span className={s.who}>
          <span className={s.whoName}>{i.name}</span>
          {i.description ? <span className={s.whoSub}>{i.description}</span> : null}
        </span>
      ),
    },
    {
      key: 'clients', header: 'Clients', sortable: true, help: 'Clients in this industry. Click the number to see them. An industry in use can’t be deleted.', align: 'right', className: 'num',
      render: (i) => (i.clients ? <Link href={`/console/clients?industry_id=${i.id}`}>{fmtNumber(i.clients)}</Link> : '0'),
    },
    { key: 'created_at', header: 'Added', sortable: true, nowrap: true, render: (i) => fmtDate(i.created_at) },
  ];

  return (
    <div className={s.page}>
      <PageHeader
        title="Industries"
        description="The industries a client can belong to. Pick one when you onboard or edit a client."
        actions={<Button variant="primary" icon="plus" onClick={() => setEditing('new')}>Add industry</Button>}
      />
      <DataTable
        caption="Industries"
        columns={columns}
        rows={list.items}
        rowKey={(i) => i.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load industries."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={
          <EmptyState title="No industries yet" action={<Button variant="primary" onClick={() => setEditing('new')}>Add your first industry</Button>}>
            Add the industries your clients work in, like Electronics or Fashion.
          </EmptyState>
        }
        rowMenu={(i) => (
          <RowMenu
            label={`Actions for ${i.name}`}
            items={[
              { label: 'Edit industry', icon: 'edit', tip: 'Change its name or description.', onSelect: () => setEditing(i) },
              {
                label: 'Delete industry', icon: 'trash', danger: true, tip: 'Remove it from the list. You confirm first.', onSelect: () => setDeleting(i),
                disabled: i.clients > 0, reason: i.clients > 0 ? `${plural(i.clients, 'client')} use it. Move them first.` : undefined,
              },
            ]}
          />
        )}
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Industry name', label: 'Search industries' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['industry', 'industries'])}
          />
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="industries" />}
      />

      <IndustryDialog industry={editing} onClose={() => setEditing(null)} onSaved={() => list.reload()} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? 'industry'}?`}
        confirmLabel="Delete industry"
        busyLabel="Deleting…"
        onConfirm={async () => {
          if (!deleting) return;
          await api(`${CONSOLE_API}/industries/${deleting.id}`, { method: 'DELETE', body: {} });
          toast(`${deleting.name} deleted`);
          list.reload();
        }}
      >
        It disappears from the industry list. No client uses it, so nothing else changes.
      </ConfirmDialog>
    </div>
  );
}

interface Values { name: string; description: string }

function IndustryDialog({ industry, onClose, onSaved }: { industry: Industry | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState<Values>({ name: '', description: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const val = useValidation(v, (x: Values) => ({ name: !x.name.trim() ? 'Name the industry' : undefined }), { root });
  const isNew = industry === 'new';
  const current = industry && industry !== 'new' ? industry : null;

  useEffect(() => {
    if (industry) {
      setV(current ? { name: current.name, description: current.description || '' } : { name: '', description: '' });
      setBanner(null);
      val.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [industry]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!industry || !val.submit()) return;
    const body = { name: v.name.trim(), description: v.description.trim() || null };
    setBusy(true); setBanner(null);
    try {
      if (current) await api(`${CONSOLE_API}/industries/${current.id}`, { method: 'PATCH', body });
      else await api(`${CONSOLE_API}/industries`, { method: 'POST', body });
      toast(current ? `Industry saved: ${body.name}` : `Industry added: ${body.name}`);
      onSaved();
      onClose();
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={!!industry}
      onClose={busy ? () => {} : onClose}
      title={isNew ? 'Add industry' : `Edit ${current?.name ?? 'industry'}`}
      description={current?.clients ? `${plural(current.clients, 'client')} use it. A new name shows for them too.` : 'Shown when you pick a client’s industry.'}
    >
      <form ref={root} className={s.dialogForm} onSubmit={submit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput label="Industry name" value={v.name} maxLength={80} autoComplete="off" placeholder="Electronics & technology" required
          error={val.errors.name} onValueChange={(x) => setV((o) => ({ ...o, name: x }))} data-autofocus />
        <Textarea label="Description" optional tip="A short note for the console team. Clients don’t see it." value={v.description} maxLength={255} rows={3}
          onValueChange={(x) => setV((o) => ({ ...o, description: x }))} />
        <div className="form-actions" style={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">{isNew ? 'Add industry' : 'Save industry'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
