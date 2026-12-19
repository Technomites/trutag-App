'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation } from '@/lib/forms';
import { fmtDateTime } from '@/lib/format';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import {
  Avatar, Banner, Button, ConfirmDialog, DataTable, ErrorState, KeyValue, PageHeader, PasswordInput, Skeleton, StatusPill, TextInput, useToast,
  type Column,
} from '@/ui';
import { useConsoleMe } from '@/ui/shells/ConsoleShell';
import { useResource } from '../_components/useResource';
import { CONSOLE_API, ROLE_LABEL, type Me } from '../_components/types';
import s from '../_components/console.module.css';

export default function ProfilePage() {
  const { data: me, setData, loading, error, reload } = useResource<Me>(`${CONSOLE_API}/me`);
  const shell = useConsoleMe();
  const [historyTick, setHistoryTick] = useState(0); // remount the history after a password change

  return (
    <div className={s.page}>
      <PageHeader title="My profile" description="Your iinovon console account. Super Admins sign in with email and password." />
      {error && !me ? (
        <div className="card"><ErrorState title="We couldn’t load your profile." onRetry={reload}>{error.message}</ErrorState></div>
      ) : (
        <div className={s.cards2}>
          <DetailsCard me={me} loading={loading} onSaved={(m) => { setData((d) => (d ? { ...d, ...m } : d)); void shell.reload(); }} onSignedOut={reload} />
          <PasswordCard onChanged={() => { reload(); setHistoryTick((t) => t + 1); }} />
        </div>
      )}
      <SecurityHistory key={historyTick} />
    </div>
  );
}

function DetailsCard({ me, loading, onSaved, onSignedOut }: { me: Me | null; loading: boolean; onSaved: (m: Partial<Me>) => void; onSignedOut: () => void }) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [confirmOut, setConfirmOut] = useState(false);
  const values = { name };
  const val = useValidation(values, (x: { name: string }) => ({ name: !x.name.trim() ? 'Enter your full name' : undefined }), { root });

  useEffect(() => { if (me) setName(me.name); }, [me]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!me || !val.submit()) return;
    if (name.trim() === me.name) { toast('Nothing changed'); return; }
    setBusy(true); setBanner(null);
    try {
      const res = await api<{ item: Me }>(`${CONSOLE_API}/me`, { method: 'PATCH', body: { name: name.trim() } });
      onSaved(res.item);
      toast('Profile saved');
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="pf-details">
      <form ref={root} className="stack" onSubmit={submit} noValidate>
        <h2 id="pf-details">Details</h2>
        {!me ? (
          <div className="stack" aria-busy={loading}>
            <Skeleton width={48} height={48} />
            <Skeleton height={40} />
            <Skeleton height={40} />
          </div>
        ) : (
          <>
            <div className="row">
              <Avatar name={me.name} />
              <div className={s.who}>
                <span className={s.whoName}>{me.name}</span>
                <span className={s.whoSub}>{ROLE_LABEL[me.role] ?? me.role}</span>
              </div>
            </div>
            {banner ? <Banner tone="danger">{banner}</Banner> : null}
            <TextInput label="Full name" value={name} maxLength={120} autoComplete="name" required error={val.errors.name} onValueChange={setName} />
            <TextInput label="Email" type="email" value={me.email} readOnly autoComplete="email"
              hint="You sign in with this. Ask another Super Admin to change it from iinovon team." />
            <KeyValue items={[
              ['Role', ROLE_LABEL[me.role] ?? me.role],
              ['Sign-in', me.role === 'super_admin' ? 'Email and password' : 'Password and authenticator code'],
              ['Last sign-in', fmtDateTime(me.last_sign_in_at)],
              ['Time zone', 'Asia/Karachi (Pakistan time, UTC+5)'],
            ]} />
            <div className="form-actions">
              <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">Save changes</Button>
              {me.other_sessions ? (
                <Button onClick={() => setConfirmOut(true)} icon="logout" data-tip="Ends your console sessions in every other browser. This one stays signed in.">
                  Sign out {me.other_sessions === 1 ? '1 other device' : `${me.other_sessions} other devices`}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </form>
      <ConfirmDialog
        open={confirmOut}
        onClose={() => setConfirmOut(false)}
        title="Sign out your other devices?"
        confirmLabel="Sign them out"
        busyLabel="Signing out…"
        onConfirm={async () => {
          await api(`${CONSOLE_API}/me/sign-out-others`, { method: 'POST', body: {} });
          toast('Other devices signed out');
          onSignedOut();
        }}
      >
        Every other browser signed in to this console is signed out at once. This one stays signed in.
      </ConfirmDialog>
    </section>
  );
}

interface PwValues { current_password: string; new_password: string; confirm: string }

function PasswordCard({ onChanged }: { onChanged: () => void }) {
  const toast = useToast();
  const root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState<PwValues>({ current_password: '', new_password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const val = useValidation(v, (x: PwValues) => ({
    current_password: !x.current_password ? 'Enter your current password' : undefined,
    new_password: !passwordOk(x.new_password) ? passwordProblem(x.new_password)
      : x.new_password === x.current_password ? PASSWORD_MESSAGES.reused : undefined,
    confirm: !x.confirm ? 'Type the new password again' : x.confirm !== x.new_password ? PASSWORD_MESSAGES.mismatch : undefined,
  }), { root });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setDone(false);
    if (!val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      await api(`${CONSOLE_API}/me/password`, { method: 'POST', body: { current_password: v.current_password, new_password: v.new_password } });
      setV({ current_password: '', new_password: '', confirm: '' });
      val.reset();
      setDone(true);
      toast('Password changed');
      onChanged();
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="pf-pw">
      <form ref={root} className="stack" onSubmit={submit} noValidate>
        <h2 id="pf-pw">Change password</h2>
        {done ? (
          <Banner tone="success" title="Password changed.">You’re signed out on your other devices. We emailed you to confirm.</Banner>
        ) : null}
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <PasswordInput label="Current password" value={v.current_password} autoComplete="current-password" required
          error={val.errors.current_password} onValueChange={(x) => setV((o) => ({ ...o, current_password: x }))} />
        <PasswordInput label="New password" value={v.new_password} showRules autoComplete="new-password" required hint="Can’t be one you’ve used recently on this account."
          error={val.errors.new_password} onValueChange={(x) => setV((o) => ({ ...o, new_password: x }))} />
        <PasswordInput label="Confirm new password" value={v.confirm} autoComplete="new-password" required
          error={val.errors.confirm} onValueChange={(x) => setV((o) => ({ ...o, confirm: x }))}
          hint={v.confirm && v.confirm === v.new_password ? 'Passwords match.' : undefined} />
        <p className="caption muted">Changing it signs you out of your other devices.</p>
        <div className="form-actions">
          <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">Change password</Button>
        </div>
        <p className="caption muted">Forgot it? Ask another Super Admin to send you a reset link.</p>
      </form>
    </section>
  );
}

interface PasswordEvent { id: number; at: string; action: string; detail: string | null; by_name: string; ip: string | null; device: string | null }
interface SignIn { id: number; at: string; result: 'ok' | 'wrong_password' | 'wrong_code' | 'locked' | 'blocked'; ip: string | null; device: string | null }
interface Security { password_changed_at: string | null; account_created_at: string | null; password_events: PasswordEvent[]; sign_ins: SignIn[] }

const SIGN_IN_RESULT: Record<SignIn['result'], [string, 'green' | 'danger' | 'warning']> = {
  ok: ['Signed in', 'green'], wrong_password: ['Wrong password', 'danger'], wrong_code: ['Wrong code', 'danger'],
  locked: ['Paused (too many tries)', 'warning'], blocked: ['Blocked', 'warning'],
};
const where = (r: { ip: string | null; device: string | null }) => (
  <span className={`${s.who} ${s.deviceCell}`}>
    <span>{r.device || 'Unknown device'}</span>
    {r.ip ? <span className={`${s.whoSub} mono`}>{r.ip}</span> : null}
  </span>
);

/** When the password changed, who did it and from where; then the last sign-ins. */
function SecurityHistory() {
  const { data, error, loading, reload } = useResource<Security>(`${CONSOLE_API}/me/security`);

  const pwColumns: Column<PasswordEvent>[] = [
    { key: 'at', header: 'When', nowrap: true, render: (e) => fmtDateTime(e.at) },
    {
      key: 'action', header: 'What happened',
      render: (e) => (
        <span className={s.who}>
          <span className={s.whoName}>{e.action}</span>
          {e.detail ? <span className={s.whoSub}>{e.detail}</span> : null}
        </span>
      ),
    },
    { key: 'by', header: 'By', help: 'Who made the change: you, or another Super Admin who sent you a reset link.', render: (e) => e.by_name },
    { key: 'where', header: 'Device · IP address', render: where },
  ];
  const signInColumns: Column<SignIn>[] = [
    { key: 'at', header: 'When', nowrap: true, render: (r) => fmtDateTime(r.at) },
    { key: 'result', header: 'Result', help: 'Failed tries are listed too, so you can spot sign-ins that weren’t you.', render: (r) => <StatusPill status={r.result} tone={SIGN_IN_RESULT[r.result]?.[1]}>{SIGN_IN_RESULT[r.result]?.[0] ?? r.result}</StatusPill> },
    { key: 'where', header: 'Device · IP address', render: where },
  ];

  return (
    <>
      <section className="stack" aria-labelledby="pf-pwhist">
        <div>
          <h2 id="pf-pwhist">Password history</h2>
          <p className="muted">
            {data?.password_changed_at
              ? <>Password last changed <strong>{fmtDateTime(data.password_changed_at)}</strong>.</>
              : data ? <>No password change recorded since the account was created{data.account_created_at ? ` (${fmtDateTime(data.account_created_at)})` : ''}.</> : '\u00a0'}
          </p>
        </div>
        <DataTable
          caption="Password history"
          columns={pwColumns}
          rows={data?.password_events ?? []}
          rowKey={(e) => e.id}
          loading={loading && !data}
          error={error}
          onRetry={reload}
          errorTitle="We couldn’t load your password history."
          empty={<p className="muted" style={{ padding: 'var(--space-4)' }}>Nothing yet. Password changes and reset links for your account show here.</p>}
        />
      </section>
      <section className="stack" aria-labelledby="pf-signins">
        <h2 id="pf-signins">Recent sign-ins</h2>
        <DataTable
          caption="Recent sign-ins"
          columns={signInColumns}
          rows={data?.sign_ins ?? []}
          rowKey={(r) => r.id}
          loading={loading && !data}
          error={error}
          onRetry={reload}
          errorTitle="We couldn’t load your sign-ins."
          empty={<p className="muted" style={{ padding: 'var(--space-4)' }}>No sign-ins yet.</p>}
        />
      </section>
    </>
  );
}
