'use client';
/**
 * Every per-user action (F10 row menu) with its confirm dialog. Shared by the Users list and User detail.
 *
 *   const ua = useUserActions({ onDone: list.reload });
 *   <RowMenu items={ua.items(user)} label={`Actions for ${user.name}`} />
 *   {ua.dialogs}
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, isApiError } from '@/lib/api';
import { isEmail, MSG, messageOf } from '@/lib/forms';
import { ConfirmDialog, Dialog, Button, Banner, PasswordInput, Select, TextInput, TypedConfirmDialog, useToast, type MenuItem } from '@/ui';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import { useMe } from '@/ui/shells/DashboardShell';
import type { User } from './types';

export type UserAction =
  | 'role' | 'edit' | 'resend' | 'cancel-invite' | 'force-reset' | 'sign-out-all' | 'suspend' | 'unlock'
  | 'deactivate' | 'reactivate' | 'delete';

export const ADMIN_HINT = 'Only a Client admin can change a Client admin’s account.';
export const SELF_HINT = 'You can’t change your own role, deactivate or delete yourself. Another Client admin has to.';

interface Opts {
  /** Called after any successful change (reload the list / detail). */
  onDone?: (action: UserAction, user: User) => void;
  /** Called after cancel-invite / delete (the user no longer exists). */
  onGone?: (user: User) => void;
  /** Roles for "Change role" (users list response carries them). Fetched lazily when missing. */
  roles?: RoleOpt[];
}

interface RoleOpt { id: number; name: string; locked?: boolean | number; grantable?: boolean }
interface ActionResponse { ok: true; message?: string }

export function useUserActions({ onDone, onGone, roles: rolesProp }: Opts = {}) {
  const { can, isAdmin } = useMe();
  const toast = useToast();
  const [open, setOpen] = useState<{ action: UserAction; user: User } | null>(null);
  const [roles, setRoles] = useState<RoleOpt[] | null>(rolesProp ?? null);
  useEffect(() => { if (rolesProp) setRoles(rolesProp); }, [rolesProp]);

  const close = useCallback(() => setOpen(null), []);

  /** POST /users/:id/:action (or DELETE for delete); toasts the server's message. */
  const call = useCallback(async (action: UserAction, u: User, body: Record<string, unknown> = {}) => {
    let res: ActionResponse;
    if (action === 'delete') res = await api<ActionResponse>(`/api/users/${u.id}`, { method: 'DELETE', body });
    else res = await api<ActionResponse>(`/api/users/${u.id}/${action}`, { method: 'POST', body });
    toast(res?.message || 'Done');
    if (action === 'delete' || action === 'cancel-invite') onGone?.(u);
    onDone?.(action, u);
  }, [toast, onDone, onGone]);

  /** Actions that need no confirm run at once. */
  const run = useCallback(async (action: UserAction, u: User) => {
    if (action === 'resend' || action === 'unlock') {
      try { await call(action, u); } catch (e) { toast(messageOf(e)); }
      return;
    }
    setOpen({ action, user: u });
  }, [call, toast]);

  const items = useCallback((u: User): MenuItem[] => {
    const me = !!u.me;
    const edit = can('users', 'edit');
    const it: MenuItem[] = [];
    // A Client admin's account can only be changed by another Client admin (the server enforces it too).
    if (!me && u.role.locked && !isAdmin) {
      return edit || can('users', 'delete') ? [{ label: 'Change this Client admin', icon: 'lock', disabled: true, reason: ADMIN_HINT }] : [];
    }
    // Old invitations (from before users were created directly): set a password with Edit to activate them.
    if (edit && u.status !== 'deactivated') it.push({ label: me ? 'Edit' : 'Edit / set password', icon: 'edit', tip: me ? 'Change your name or phone. Your password is changed on My profile.' : u.status === 'invited' ? 'Set a password so they can sign in.' : 'Change their name, email, phone, or set a new password for them.', onSelect: () => void run('edit', u) });
    if (!me && edit && u.status !== 'invited') it.push({ label: 'Change role', icon: 'roles', tip: 'Pick another role. They see the change on their next page load.', onSelect: () => void run('role', u) });
    if (edit && u.status === 'locked') it.push({ label: 'Unlock now', icon: 'unlock', tip: 'Let them sign in again now instead of waiting for the lock to end.', onSelect: () => void run('unlock', u) });
    if (edit && (u.status === 'suspended' || u.status === 'deactivated')) it.push({ label: 'Activate', icon: 'user-check', tip: 'Let them sign in again with their current password.', onSelect: () => void run('reactivate', u) });
    if (edit && (u.status === 'active' || u.status === 'locked')) it.push({ label: 'Sign out of all devices', icon: 'logout', tip: 'Ends every session they have. Their password stays the same.', onSelect: () => void run('sign-out-all', u) });
    if (edit && !me && ['active', 'suspended', 'locked'].includes(u.status)) it.push({ label: 'Deactivate', icon: 'user-x', danger: true, tip: 'Blocks sign-in and signs them out. Their history stays; you can activate them later.', onSelect: () => void run('deactivate', u) });
    if (!me && can('users', 'delete')) it.push({ label: 'Delete user', icon: 'trash', danger: true, tip: 'Removes the account for good. Their name stays in the logs.', onSelect: () => void run('delete', u) });
    if (me && (edit || can('users', 'delete'))) it.push({ label: 'Change role or deactivate', icon: 'lock', disabled: true, reason: SELF_HINT });
    return it;
  }, [can, isAdmin, run]);

  // Roles for the Change role dialog.
  useEffect(() => {
    if (open?.action !== 'role' || roles) return;
    api<{ roles?: RoleOpt[] }>('/api/users', { query: { page_size: 1 } })
      .then((r) => setRoles(r.roles ?? []))
      .catch(() => setRoles([]));
  }, [open, roles]);

  const u = open?.user;
  const a = open?.action;

  const dialogs: ReactNode = u ? (
    <>
      <ConfirmDialog
        open={a === 'cancel-invite'}
        onClose={close}
        title={`Cancel the invitation to ${u.name}?`}
        confirmLabel="Cancel invitation"
        busyLabel="Cancelling…"
        cancelLabel="Keep invitation"
        onConfirm={() => call('cancel-invite', u)}
      >
        The link in their email stops working. You can invite them again later.
      </ConfirmDialog>
      <ConfirmDialog
        open={a === 'reactivate'}
        onClose={close}
        title={`Activate ${u.name}?`}
        confirmLabel="Activate"
        busyLabel="Activating…"
        danger={false}
        onConfirm={() => call('reactivate', u)}
      >
        They can sign in again with their current password and see the same data as before. To give them a new password, use Edit.
      </ConfirmDialog>
      <ConfirmDialog
        open={a === 'force-reset'}
        onClose={close}
        title={`Force a password reset for ${u.name}?`}
        confirmLabel="Force reset"
        busyLabel="Resetting…"
        onConfirm={() => call('force-reset', u)}
      >
        Their current password stops working now and they’re signed out everywhere. We email them a link to set a new one. You won’t see the new password.
      </ConfirmDialog>
      <ConfirmDialog
        open={a === 'sign-out-all'}
        onClose={close}
        title={`Sign ${u.name} out of all devices?`}
        confirmLabel="Sign out everywhere"
        busyLabel="Signing out…"
        onConfirm={() => call('sign-out-all', u)}
      >
        {u.me ? 'Every device except this one' : 'Every device'} is signed out at once. Their password doesn’t change.
      </ConfirmDialog>
      <SuspendDialog open={a === 'suspend'} user={u} onClose={close} onConfirm={(reason) => call('suspend', u, reason ? { reason } : {})} />
      <ConfirmDialog
        open={a === 'deactivate'}
        onClose={close}
        title={`Deactivate ${u.name}?`}
        confirmLabel="Deactivate"
        busyLabel="Deactivating…"
        onConfirm={() => call('deactivate', u)}
      >
        For people who have left. They’re signed out and can’t sign in. Their past actions stay in the logs, and a Client admin can activate them again.
      </ConfirmDialog>
      <TypedConfirmDialog
        open={a === 'delete'}
        onClose={close}
        title={`Delete ${u.name} for good?`}
        confirmLabel="Delete user"
        busyLabel="Deleting…"
        expected={u.email}
        inputLabel="Type their email to confirm"
        onConfirm={() => call('delete', u, { confirm_email: u.email })}
      >
        This can’t be undone. They’re signed out at once and lose all access. Their name stays in the audit trail and encoding logs, marked as deleted. To keep the account but block it, deactivate instead.
      </TypedConfirmDialog>
      <RoleDialog open={a === 'role'} user={u} roles={roles} onClose={close} onDone={(msg) => { toast(msg); onDone?.('role', u); }} />
      <EditDialog open={a === 'edit'} user={u} onClose={close} onDone={() => { toast('Saved'); onDone?.('edit', u); }} />
    </>
  ) : null;

  return useMemo(() => ({ items, run, dialogs }), [items, run, dialogs]);
}

/* ---------------------------------------------------------------- dialogs */

function SuspendDialog({ open, user, onClose, onConfirm }: { open: boolean; user: User; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  useEffect(() => { if (open) setReason(''); }, [open]);
  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={`Suspend ${user.name}?`}
      confirmLabel="Suspend"
      busyLabel="Suspending…"
      onConfirm={() => onConfirm(reason.trim())}
      extra={
        <TextInput
          label="Reason (shown to admins only)"
          optional
          maxLength={120}
          value={reason}
          onValueChange={setReason}
          data-autofocus
        />
      }
    >
      They’re signed out at once and can’t sign in until an admin reactivates them. Nothing is deleted.
    </ConfirmDialog>
  );
}

function RoleDialog({ open, user, roles, onClose, onDone }: {
  open: boolean; user: User; roles: RoleOpt[] | null; onClose: () => void; onDone: (msg: string) => void;
}) {
  const [roleId, setRoleId] = useState(String(user.role.id));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setRoleId(String(user.role.id)); setErr(null); setBusy(false); } }, [open, user.role.id]);
  const save = async () => {
    if (Number(roleId) === user.role.id) { onClose(); return; }
    setBusy(true); setErr(null);
    try {
      const r = await api<{ item: User }>(`/api/users/${user.id}`, { method: 'PATCH', body: { role_id: Number(roleId) } });
      const name = r.item?.role?.name ?? roles?.find((x) => x.id === Number(roleId))?.name ?? '';
      onClose();
      onDone(`${user.name} is now ${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`);
    } catch (e) {
      setErr(isApiError(e) ? e.message : messageOf(e));
    } finally { setBusy(false); }
  };
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      title={`Role for ${user.name}`}
      description="They see the change the next time a page loads. Only a Client admin can make someone a Client admin, and you can only give roles that don’t go beyond your own access."
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} loading={busy} loadingText="Saving…" disabled={!roles?.length}>Save role</Button>
        </>
      }
    >
      <Select
        label="Role"
        tip="Decides what they can see and do. There must always be at least one Client admin."
        value={roleId}
        onValueChange={setRoleId}
        options={(roles ?? [{ id: user.role.id, name: user.role.name }]).map((r) => ({
          value: String(r.id),
          label: r.grantable === false && r.id !== user.role.id ? `${r.name} (you can’t give this role)` : r.name,
          disabled: r.grantable === false && r.id !== user.role.id,
        }))}
        data-autofocus
      />
      {err ? <Banner tone="danger">{err}</Banner> : null}
    </Dialog>
  );
}

function EditDialog({ open, user, onClose, onDone }: { open: boolean; user: User; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [email, setEmail] = useState(user.email);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) { setName(user.name); setPhone(user.phone ?? ''); setEmail(user.email); setPw(''); setPw2(''); setTried(false); setErr(null); setFieldErr({}); setBusy(false); }
  }, [open, user.name, user.phone, user.email]);
  const nameErr = (tried && !name.trim() ? 'Enter their full name' : undefined) || fieldErr.name;
  const emailChanged = !user.me && email.trim().toLowerCase() !== user.email.toLowerCase();
  const emailBad = emailChanged && (!email.trim() || !isEmail(email));
  const emailErr = (tried && emailBad ? (!email.trim() ? 'Enter their email' : MSG.validEmail) : undefined) || fieldErr.email;
  const pwErr = (tried && pw && !passwordOk(pw) ? passwordProblem(pw) : undefined) || fieldErr.password;
  const pw2Err = tried && pw && pw2 !== pw ? PASSWORD_MESSAGES.mismatch : undefined;
  const save = async () => {
    setTried(true);
    if (!name.trim() || emailBad || (pw && (!passwordOk(pw) || pw2 !== pw))) { requestAnimationFrame(() => document.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"]')?.focus()); return; }
    setBusy(true); setErr(null); setFieldErr({});
    try {
      await api(`/api/users/${user.id}`, { method: 'PATCH', body: { name: name.trim(), phone: phone.trim() || null, ...(emailChanged ? { email: email.trim() } : {}), ...(pw ? { password: pw } : {}) } });
      onClose();
      onDone();
    } catch (e) {
      if (isApiError(e) && e.field) setFieldErr({ [e.field]: e.message });
      else setErr(messageOf(e));
    } finally { setBusy(false); }
  };
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      title={`Edit ${user.name}`}
      description={user.me ? "Ask another Client admin to change your email. Change your password on My profile." : "A new email or password signs them out everywhere. No email is sent: tell them yourself."}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} loading={busy} loadingText="Saving…">Save</Button>
        </>
      }
    >
      <TextInput label="Full name" maxLength={120} autoComplete="off" value={name} onValueChange={setName} error={nameErr} data-autofocus />
      <TextInput label="Phone" optional type="tel" maxLength={30} placeholder="+92 3xx xxxxxxx" value={phone} onValueChange={setPhone} error={fieldErr.phone} />
      {user.me ? null : (
        <>
          <TextInput label="Email" type="email" maxLength={190} autoComplete="off" tip="They sign in with this email." value={email} onValueChange={setEmail} error={emailErr} />
          <PasswordInput label="New password" optional tip="Only fill this in to replace their password. Share the new one with them yourself." hint="Leave empty to keep their current password. A new password signs them out everywhere." autoComplete="new-password" showRules={!!pw} value={pw} onValueChange={(x) => { setPw(x); setFieldErr(({ password: _gone, ...rest }) => rest); }} error={pwErr} />
          {pw ? <PasswordInput label="Confirm new password" autoComplete="new-password" value={pw2} onValueChange={setPw2} error={pw2Err} /> : null}
        </>
      )}
      {err ? <Banner tone="danger">{err}</Banner> : null}
    </Dialog>
  );
}
