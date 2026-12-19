'use client';
/** Sessions / sign-ins / password changes tables (User detail and My profile · Security). */
import type { ReactNode } from 'react';
import { fmtDateTime } from '@/lib/format';
import { Button, Card, StatusPill } from '@/ui';
import type { PasswordChangeRow, SessionRow, SignInRow } from './types';
import a from './admin.module.css';

export function SessionsTable({ sessions, empty, onSignOut, busyId }: {
  sessions: SessionRow[];
  empty: string;
  /** Per-row "Sign out" (own sessions only). */
  onSignOut?: (s: SessionRow) => void;
  busyId?: number | null;
}) {
  return (
    <div className={a.tableWrap}>
      <table className={a.simple}>
        <caption className="visually-hidden">Active sessions</caption>
        <thead>
          <tr>
            <th scope="col">Device</th><th scope="col">Place</th><th scope="col">IP address</th><th scope="col" data-tip="When this device last used the dashboard, in Pakistan time.">Last active</th>
            {onSignOut ? <th scope="col" className={a.right}><span className="visually-hidden">Action</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {sessions.length ? sessions.map((s) => (
            <tr key={s.id}>
              <td>
                {s.device || 'Unknown device'}
                {s.current ? <> <StatusPill status="active" tip="The device you’re using right now.">This device</StatusPill></> : null}
                {s.staff_access ? <> <StatusPill tone="warning" tip="An iinovon support person signed in to this dashboard to help.">iinovon staff</StatusPill></> : null}
              </td>
              <td>{s.place || '—'}</td>
              <td className="nowrap">{s.ip || '—'}</td>
              <td className="nowrap">{s.current ? 'Now' : fmtDateTime(s.last_active_at)}</td>
              {onSignOut ? (
                <td className={a.right}>
                  {s.current ? null : (
                    <Button onClick={() => onSignOut(s)} loading={busyId === s.id} loadingText="Signing out…" aria-label={`Sign out ${s.device || 'this device'}`}>Sign out</Button>
                  )}
                </td>
              ) : null}
            </tr>
          )) : <tr><td colSpan={onSignOut ? 5 : 4} className={a.none}><span className={a.noneText}>{empty}</span></td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function signInLabel(result: string): string {
  const map: Record<string, string> = {
    ok: 'Signed in', success: 'Signed in', done: 'Signed in', signed_in: 'Signed in',
    wrong_password: 'Failed: wrong password', wrong_code: 'Failed: wrong code', failed: 'Failed', locked: 'Locked',
    signed_out: 'Signed out', blocked: 'Blocked',
  };
  return map[result] ?? (result ? result.charAt(0).toUpperCase() + result.slice(1).replace(/_/g, ' ') : '—');
}

export function SignInsTable({ rows, empty }: { rows: SignInRow[]; empty: ReactNode }) {
  return (
    <div className={a.tableWrap}>
      <table className={a.simple}>
        <caption className="visually-hidden">Recent sign-ins</caption>
        <thead><tr><th scope="col" data-tip="Pakistan time.">When</th><th scope="col" data-tip="Whether the sign-in worked. Five wrong passwords in a row lock the account for a while.">Result</th><th scope="col">Device</th><th scope="col">IP address</th></tr></thead>
        <tbody>
          {rows.length ? rows.map((r, i) => (
            <tr key={i}>
              <td className="nowrap">{fmtDateTime(r.at)}</td>
              <td className="nowrap">{signInLabel(r.result)}</td>
              <td>{r.device || '—'}</td>
              <td className="nowrap">{r.ip || '—'}</td>
            </tr>
          )) : <tr><td colSpan={4} className={a.none}><span className={a.noneText}>{empty}</span></td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export function PasswordChanges({ rows, empty }: { rows: PasswordChangeRow[]; empty: string }) {
  return (
    <Card title="Password changes" help="Each time this password was set or changed, and by whom." flush action={<span className={a.note}>Passwords are never stored in a readable form or shown, to anyone.</span>}>
      <div className={a.tableWrap}>
        <table className={a.simple}>
          <caption className="visually-hidden">Password changes</caption>
          <thead><tr><th scope="col">When</th><th scope="col">Changed by</th><th scope="col">How</th><th scope="col">IP address</th><th scope="col">Device</th></tr></thead>
          <tbody>
            {rows.length ? rows.map((p, i) => (
              <tr key={i}>
                <td className="nowrap">{fmtDateTime(p.at)}</td>
                <td>{p.by || '—'}</td>
                <td>{p.how || '—'}</td>
                <td className="nowrap">{p.ip || '—'}</td>
                <td>{p.device || '—'}</td>
              </tr>
            )) : <tr><td colSpan={5} className={a.none}><span className={a.noneText}>{empty}</span></td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
