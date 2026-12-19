'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { isEmail, messageOf, useValidation } from '@/lib/forms';
import { fmtDateTime } from '@/lib/format';
import { PASSWORD_MESSAGES, generateTempPassword, passwordOk } from '@/lib/password';
import { useList } from '@/lib/useList';
import {
  Banner, Button, Checkbox, ConfirmDialog, DataTable, Dialog, EmptyState, PageHeader, Pagination, PasswordChecklist, PasswordInput, RadioCards, RowMenu, Select,
  StatusPill, TextInput, Toolbar, countLine, useToast, type Column, type MenuItem,
} from '@/ui';
import { CONSOLE_API, ROLE_CAN_DO, ROLE_LABEL, type StaffRole, type Teammate } from '../_components/types';
import s from '../_components/console.module.css';

type Confirm = { kind: 'deactivate' | 'delete' | 'reset2fa' | 'sendReset'; m: Teammate } | null;

const isLocked = (m: Teammate) => !!m.locked_until && new Date(m.locked_until).getTime() > Date.now();

export default function TeamPage() {
  const toast = useToast();
  const list = useList<Teammate>(`${CONSOLE_API}/team`, { sort: 'name', dir: 'asc', filters: { role: '', status: '' } });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Teammate | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [settingPw, setSettingPw] = useState<Teammate | null>(null);

  const activate = async (m: Teammate) => {
    try {
      await api(`${CONSOLE_API}/team/${m.id}/activate`, { method: 'POST', body: {} });
      toast(`${m.name} can sign in again`);
      list.reload();
    } catch (e) { toast(messageOf(e)); }
  };

  const menu = (m: Teammate): MenuItem[] => {
    const self = !!m.is_self;
    const off = m.status === 'inactive';
    return [
      { label: 'Edit member', icon: 'edit', tip: 'Change their name, email or role.', onSelect: () => setEditing(m) },
      {
        label: 'Send password reset', icon: 'mail', tip: 'Email them a link to choose a new password.', disabled: self || off,
        reason: self ? 'Change your own password in My profile.' : off ? 'Activate them first.' : undefined,
        onSelect: () => setConfirm({ kind: 'sendReset', m }),
      },
      {
        label: 'Set password', icon: 'key', disabled: self,
        tip: 'Type a new password for them. They’re signed out everywhere and use the new one next time.',
        reason: self ? 'Change your own password on My profile.' : undefined,
        onSelect: () => setSettingPw(m),
      },
      ...(m.role === 'operator' ? [{
        label: 'Reset two-factor', icon: 'shield' as const, tip: 'Operator sets up the authenticator again at next sign-in.',
        reason: 'Operators use an authenticator code at the encoding station.',
        onSelect: () => setConfirm({ kind: 'reset2fa', m }),
      }] : []),
      {
        label: off ? 'Activate' : 'Deactivate', icon: off ? 'user-check' : 'user-x', disabled: self,
        tip: off ? 'Let them sign in again.' : 'Stop them signing in. Nothing is deleted; you can activate them later.',
        reason: self ? 'You can’t deactivate or delete yourself. Another Super Admin has to.' : undefined,
        onSelect: () => (off ? activate(m) : setConfirm({ kind: 'deactivate', m })),
      },
      {
        label: 'Delete member', icon: 'trash', danger: true, disabled: self, tip: 'Permanently remove their account. You confirm first.',
        reason: self ? 'You can’t delete yourself.' : undefined,
        onSelect: () => setConfirm({ kind: 'delete', m }),
      },
    ];
  };

  const columns: Column<Teammate>[] = [
    {
      key: 'name', header: 'Name', sortable: true,
      render: (m) => (
        <span className={s.who}>
          <span className={s.whoName}>{m.name}{m.is_self ? <span className={s.self}> (you)</span> : null}</span>
          <span className={s.whoSub}>{m.email}</span>
        </span>
      ),
    },
    { key: 'role', header: 'Role', sortable: true, nowrap: true, help: 'Super Admins use this console; operators only sign in at encoding stations.', render: (m) => ROLE_LABEL[m.role] ?? m.role },
    { key: 'can', header: 'Can do', render: (m) => <span className="muted">{ROLE_CAN_DO[m.role] ?? '—'}</span> },
    {
      key: 'status', header: 'Status', sortable: true, help: 'Inactive people can’t sign in anywhere. Locked means too many wrong passwords; it clears by itself.',
      render: (m) => (
        <span className={s.who}>
          {isLocked(m) ? <StatusPill status="locked" /> : <StatusPill status={m.status} />}
          {m.status === 'active' && m.must_change_password ? <span className={s.whoSub}>Must change password</span> : null}
          {m.status === 'active' && m.role === 'operator' && m.two_factor === false ? <span className={s.whoSub}>Two-factor not set up</span> : null}
        </span>
      ),
    },
    { key: 'last_sign_in_at', header: 'Last sign-in', sortable: true, help: 'Their last sign-in to the console or a station (Pakistan time).', nowrap: true, render: (m) => (m.last_sign_in_at ? fmtDateTime(m.last_sign_in_at) : 'Never') },
  ];

  const cm = confirm?.m;
  const confirmCopy: Record<NonNullable<Confirm>['kind'], { title: string; body: string; label: string; busy: string; danger: boolean; run: (m: Teammate) => Promise<string> }> = {
    deactivate: {
      title: `Deactivate ${cm?.name}?`,
      body: `They’re signed out at once and can’t sign in to the console or any encoding station. You can activate them again later.`,
      label: 'Deactivate', busy: 'Deactivating…', danger: true,
      run: async (m) => { await api(`${CONSOLE_API}/team/${m.id}/deactivate`, { method: 'POST', body: {} }); return `${m.name} deactivated`; },
    },
    delete: {
      title: `Delete ${cm?.name}?`,
      body: 'Their account is removed for good. What they did stays in the audit trail and batch logs. If they might come back, deactivate them instead.',
      label: 'Delete', busy: 'Deleting…', danger: true,
      run: async (m) => { await api(`${CONSOLE_API}/team/${m.id}`, { method: 'DELETE' }); return `${m.name} deleted`; },
    },
    reset2fa: {
      title: `Reset ${cm?.name}’s two-factor?`,
      body: 'Their authenticator stops working and they’re signed out everywhere. At their next sign-in they set up two-factor again and get new recovery codes.',
      label: 'Reset two-factor', busy: 'Resetting…', danger: true,
      run: async (m) => { await api(`${CONSOLE_API}/team/${m.id}/reset-2fa`, { method: 'POST', body: {} }); return `Two-factor reset for ${m.name}`; },
    },
    sendReset: {
      title: `Send ${cm?.name} a password reset link?`,
      body: `We email a link to ${cm?.email}. It works once, for 30 minutes. Any older link stops working.`,
      label: 'Send reset link', busy: 'Sending…', danger: false,
      run: async (m) => { await api(`${CONSOLE_API}/team/${m.id}/send-reset`, { method: 'POST', body: {} }); return `Reset link sent to ${m.email}`; },
    },
  };
  const cc = confirm ? confirmCopy[confirm.kind] : null;

  return (
    <div className={s.page}>
      <PageHeader
        title="iinovon team"
        description="iinovon staff who can sign in to this console or encode tags at a station."
        actions={<Button variant="primary" icon="plus" onClick={() => setAdding(true)}>Add teammate</Button>}
      />
      <DataTable
        caption="iinovon team"
        columns={columns}
        rows={list.items}
        rowKey={(m) => m.id}
        loading={list.loading}
        error={list.error}
        onRetry={list.retry}
        errorTitle="We couldn’t load the team."
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={
          <EmptyState title="Nobody else on the team yet" action={<Button onClick={() => setAdding(true)}>Add teammate</Button>}>
            Add operators for the encoding stations, or another Super Admin.
          </EmptyState>
        }
        rowMenu={(m) => <RowMenu label={`Actions for ${m.name}`} items={menu(m)} />}
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Name or email', label: 'Search the team' }}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered, ['person', 'people'])}
            filters={
              <>
                <Select label="Role" value={list.filters.role || ''} onValueChange={(v) => list.setFilter('role', v)} placeholder="Any"
                  options={[{ value: 'super_admin', label: 'Super Admin' }, { value: 'operator', label: 'Operator' }]} />
                <Select label="Status" value={list.filters.status || ''} onValueChange={(v) => list.setFilter('status', v)} placeholder="Any"
                  options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} />
              </>
            }
          />
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="people" />}
      />
      <p className="caption muted">
        Super Admins onboard clients, set themes and can open any client’s dashboard with full access. Operators only sign in at encoding stations.
      </p>

      <TeammateDialog open={adding} onClose={() => setAdding(false)} onSaved={() => list.reload()} />
      <TeammateDialog open={!!editing} member={editing} onClose={() => setEditing(null)} onSaved={() => list.reload()} />
      <SetPasswordDialog member={settingPw} onClose={() => setSettingPw(null)} onSaved={() => list.reload()} />

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={cc?.title ?? ''}
        confirmLabel={cc?.label ?? 'Confirm'}
        busyLabel={cc?.busy}
        danger={cc?.danger ?? true}
        onConfirm={async () => {
          if (!confirm || !cc) return;
          const msg = await cc.run(confirm.m);
          toast(msg);
          list.reload();
        }}
      >
        {cc?.body}
      </ConfirmDialog>
    </div>
  );
}

interface TmValues { name: string; email: string; role: StaffRole; temp_password: string }

function TeammateDialog({ open, member, onClose, onSaved }: { open: boolean; member?: Teammate | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const isEdit = !!member;
  const self = !!member?.is_self;
  const [v, setV] = useState<TmValues>({ name: '', email: '', role: 'operator', temp_password: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const val = useValidation(v, (x: TmValues) => ({
    name: !x.name.trim() ? 'Enter their full name' : undefined,
    email: !x.email.trim() ? 'Enter their email' : !isEmail(x.email) ? 'Enter a valid email address' : undefined,
    temp_password: !isEdit && !passwordOk(x.temp_password) ? PASSWORD_MESSAGES.temp : undefined,
  }), { root });

  useEffect(() => {
    if (!open) return;
    setV(member
      ? { name: member.name, email: member.email, role: member.role, temp_password: '' }
      : { name: '', email: '', role: 'operator', temp_password: generateTempPassword(16) });
    setBanner(null);
    val.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, member]);

  const copyPw = async () => {
    try { await navigator.clipboard.writeText(v.temp_password); toast('Temporary password copied'); }
    catch { toast('Select the password and copy it'); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      if (member) {
        const body: Record<string, string> = {};
        if (v.name.trim() !== member.name) body.name = v.name.trim();
        if (v.email.trim().toLowerCase() !== member.email.toLowerCase()) body.email = v.email.trim();
        if (!self && v.role !== member.role) body.role = v.role;
        if (!Object.keys(body).length) { toast('Nothing changed'); onClose(); return; }
        await api(`${CONSOLE_API}/team/${member.id}`, { method: 'PATCH', body });
        toast(body.role ? `Saved. ${v.name.trim()} signs in again with the new role` : 'Saved');
      } else {
        await api(`${CONSOLE_API}/team`, { method: 'POST', body: { name: v.name.trim(), email: v.email.trim(), role: v.role, temp_password: v.temp_password } });
        toast(`${v.name.trim()} added. Share the temporary password with them in person`, { duration: 6000 });
      }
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
      open={open}
      onClose={busy ? () => {} : onClose}
      wide
      title={member ? `Edit ${member.name}` : 'Add a teammate'}
      description={member
        ? 'Changes apply the next time they sign in. A role change signs them out everywhere.'
        : 'They sign in with this email and the temporary password you give them, then set their own.'}
    >
      <form ref={root} className={s.dialogForm} onSubmit={submit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput label="Full name" value={v.name} maxLength={120} autoComplete="off" error={val.errors.name}
          onValueChange={(x) => setV((o) => ({ ...o, name: x }))} data-autofocus />
        <TextInput label="Email" type="email" value={v.email} maxLength={190} autoComplete="off" error={val.errors.email}
          onValueChange={(x) => setV((o) => ({ ...o, email: x }))} />
        {self ? (
          <div className="stack-sm">
            <p className="label">Role</p>
            <p>{ROLE_LABEL[v.role]}</p>
            <p className="caption muted">You can’t change your own role. Another Super Admin has to.</p>
          </div>
        ) : (
          <RadioCards
            legend="Role"
            name="tm-role"
            value={v.role}
            onValueChange={(x) => setV((o) => ({ ...o, role: x as StaffRole }))}
            error={val.errors.role}
            options={[
              { value: 'operator', title: 'Operator', description: 'Signs in at encoding stations only.' },
              { value: 'super_admin', title: 'Super Admin', description: 'Onboards clients, sets themes, opens any client dashboard, manages this team.' },
            ]}
          />
        )}
        {!isEdit ? (
          <div className="stack-sm">
            <div className={s.pwRow}>
              <TextInput
                label="Temporary password"
                tip="Give this to them in person. It’s only for the first sign-in; they must pick their own."
                value={v.temp_password}
                autoComplete="off"
                spellCheck={false}
                className="mono"
                error={val.errors.temp_password}
                hint="At least 12 characters. They must change it the first time they sign in."
                onValueChange={(x) => setV((o) => ({ ...o, temp_password: x }))}
              />
            </div>
            <div className="row">
              <Button icon="refresh" data-tip="Creates a new random 16-character password." onClick={() => setV((o) => ({ ...o, temp_password: generateTempPassword(16) }))}>Generate new</Button>
              <Button icon="copy" onClick={copyPw} disabled={!v.temp_password}>Copy</Button>
            </div>
            <PasswordChecklist password={v.temp_password} />
          </div>
        ) : null}
        <div className="form-actions">
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" type="submit" loading={busy} loadingText={isEdit ? 'Saving…' : 'Adding…'}>{isEdit ? 'Save changes' : 'Add teammate'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

interface SpValues { password: string; must_change: boolean }

function SetPasswordDialog({ member, onClose, onSaved }: { member: Teammate | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState<SpValues>({ password: '', must_change: false });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const val = useValidation(v, (x: SpValues) => ({
    password: !x.password ? 'Enter a new password' : !passwordOk(x.password) ? PASSWORD_MESSAGES.rules : undefined,
  }), { root });

  useEffect(() => {
    if (!member) return;
    setV({ password: '', must_change: false });
    setBanner(null);
    val.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member]);

  const copyPw = async () => {
    try { await navigator.clipboard.writeText(v.password); toast('Password copied'); }
    catch { toast('Show the password, then select and copy it'); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!member || !val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      await api(`${CONSOLE_API}/team/${member.id}/set-password`, { method: 'POST', body: { password: v.password, must_change: v.must_change } });
      toast(`Password set for ${member.name}. They were signed out everywhere.`, { duration: 6000 });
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
      open={!!member}
      onClose={busy ? () => {} : onClose}
      title={member ? `Set a password for ${member.name}` : 'Set password'}
      description="No email is sent. Give them the new password yourself. They’re signed out everywhere and use it at their next sign-in."
    >
      <form ref={root} className={s.dialogForm} onSubmit={submit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <div className="stack-sm">
          <PasswordInput
            label="New password"
            value={v.password}
            autoComplete="new-password"
            className="mono"
            error={val.errors.password}
            onValueChange={(x) => setV((o) => ({ ...o, password: x }))}
            data-autofocus
          />
          <div className="row">
            <Button icon="refresh" data-tip="Creates a new random 16-character password." onClick={() => setV((o) => ({ ...o, password: generateTempPassword(16) }))}>Generate</Button>
            <Button icon="copy" onClick={copyPw} disabled={!v.password}>Copy</Button>
          </div>
          <PasswordChecklist password={v.password} />
        </div>
        <Checkbox
          label="Ask them to change it at next sign-in"
          description="Leave this off if they should keep using this password."
          checked={v.must_change}
          onCheckedChange={(x) => setV((o) => ({ ...o, must_change: x }))}
        />
        <div className="form-actions">
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">Set password</Button>
        </div>
      </form>
    </Dialog>
  );
}
