'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, type ApiError } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { Button, Card, ConfirmDialog, ErrorState, Skeleton, useToast } from '@/ui';
import { PasswordChanges, SessionsTable, SignInsTable } from '../../_admin/SessionsTable';
import type { PasswordChangeRow, SessionRow, SignInRow } from '../../_admin/types';
import a from '../../_admin/admin.module.css';

interface SessionsResponse { items: SessionRow[]; sign_ins: SignInRow[]; password_changes: PasswordChangeRow[] }

/** Password history, recent sign-ins and signed-in devices. Sign-in is password-only, so there is no two-factor section. */
export function SecuritySections() {
  const toast = useToast();
  const [data, setData] = useState<SessionsResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [outOthers, setOutOthers] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setData(await api<SessionsResponse>('/api/me/sessions')); } catch (e) { setError(e as ApiError); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const signOutOne = async (s: SessionRow) => {
    setBusyId(s.id);
    try { await api(`/api/me/sessions/${s.id}`, { method: 'DELETE' }); toast(`Signed out ${s.device || 'that device'}`); await load(); }
    catch (e) { toast(messageOf(e)); }
    finally { setBusyId(null); }
  };
  const others = data?.items.filter((s) => !s.current).length ?? 0;

  return (
    <div className="stack-lg">
      {error ? (
        <ErrorState title="We couldn’t load your sessions." onRetry={() => void load()}>{error.message}</ErrorState>
      ) : !data ? (
        <div aria-busy="true" className="stack"><Skeleton height={140} /><Skeleton height={200} /></div>
      ) : (
        <>
          <PasswordChanges rows={data.password_changes} empty="No password changes yet. Your first change shows here." />
          <Card
            title="Recent sign-ins"
            help="Your latest sign-in attempts, including failed ones, in Pakistan time."
            flush
            action={<span className={a.note}>Didn’t do one of these? Change your password above.</span>}
          >
            <SignInsTable rows={data.sign_ins} empty="No sign-ins yet." />
          </Card>
          <Card
            title="Where you’re signed in"
            help="Devices that are signed in to your account now. Sign out any you don’t recognise."
            flush
            action={<Button onClick={() => setOutOthers(true)} disabled={!others} data-tip="Signs out every device except this one. Your password doesn’t change.">Sign out of other devices</Button>}
          >
            <SessionsTable sessions={data.items} empty="Not signed in on any other device." onSignOut={(s) => void signOutOne(s)} busyId={busyId} />
          </Card>
        </>
      )}

      <ConfirmDialog
        open={outOthers}
        onClose={() => setOutOthers(false)}
        title="Sign out of your other devices?"
        confirmLabel="Sign out other devices"
        busyLabel="Signing out…"
        onConfirm={async () => {
          await api('/api/me/sessions/others', { method: 'DELETE' });
          toast(`Signed out of ${others} ${others === 1 ? 'other device' : 'other devices'}`);
          await load();
        }}
      >
        {others} {others === 1 ? 'device is' : 'devices are'} signed out at once. This device stays signed in.
      </ConfirmDialog>

    </div>
  );
}
