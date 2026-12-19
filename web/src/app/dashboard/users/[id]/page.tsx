'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, isApiError, type ApiError } from '@/lib/api';
import { fmtDate, fmtDateTime, initials } from '@/lib/format';
import {
  Banner, Button, ButtonLink, Card, EmptyState, ErrorState, Icon, InfoTip, KeyValue, PageHeader, Skeleton, StatusPill, type BannerTone,
} from '@/ui';
import { usePageTitle } from '@/lib/usePageTitle';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { ADMIN_HINT, SELF_HINT, useUserActions } from '../../_admin/UserActions';
import { PasswordChanges, SessionsTable, SignInsTable } from '../../_admin/SessionsTable';
import { SCOPE_LABEL, roleSummary, type User, type UserDetailResponse, type UserStatus } from '../../_admin/types';
import a from '../../_admin/admin.module.css';

export default function UserDetailPage() {
  return (
    <RequirePermission module="users">
      <UserDetail />
    </RequirePermission>
  );
}

function UserDetail() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const { can, isAdmin } = useMe();
  const [data, setData] = useState<UserDetailResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await api<UserDetailResponse>(`/api/users/${encodeURIComponent(String(id))}`)); }
    catch (e) { setError(e as ApiError); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  usePageTitle(data?.item.name);

  const ua = useUserActions({ onDone: () => void load(), onGone: () => router.push('/dashboard/users') });

  if (error && isApiError(error) && error.status === 404) {
    return (
      <div className={a.page}>
        <PageHeader back={{ href: '/dashboard/users', label: 'Users' }} title="User not found" />
        <section className="card">
          <EmptyState title="We couldn’t find this user" icon="search" action={<ButtonLink variant="primary" href="/dashboard/users">Back to users</ButtonLink>}>
            They may have been deleted, or the link is wrong.
          </EmptyState>
        </section>
      </div>
    );
  }
  if (error) {
    return (
      <div className={a.page}>
        <PageHeader back={{ href: '/dashboard/users', label: 'Users' }} title="User" />
        <ErrorState title="We couldn’t load this user." onRetry={() => void load()}>{error.message}</ErrorState>
      </div>
    );
  }
  if (!data) {
    return (
      <div className={a.page} aria-busy="true">
        <Skeleton width="40%" height={40} />
        <div className={a.grid2}><Skeleton height={220} /><Skeleton height={220} /></div>
        <Skeleton height={160} />
      </div>
    );
  }

  const u = data.item;
  const me = !!u.me;
  // Only a Client admin can change a Client admin's account.
  const adminTarget = !me && !!u.role.locked && !isAdmin;
  const edit = can('users', 'edit') && !adminTarget;
  // Every action is a visible button; disabled hints are left out because the banners below explain them.
  // "Sign out of all devices" lives in the Active sessions card below (next to the sessions it ends), not in the header too.
  const items = ua.items(u as User).filter((x) => x.visible !== false && !x.disabled && !String(x.label).startsWith('Edit') && x.label !== 'Sign out of all devices');
  const perms = u.role.permissions ?? {};
  const scope = u.role.scope ?? 'all';

  const STATUS_BANNER: Partial<Record<UserStatus, [BannerTone, ReactNode, string, 'edit' | 'unlock' | 'reactivate', boolean]>> = {
    invited: ['info', <><strong>No password yet.</strong> Set one with Edit and they can sign in right away.</>, 'Set password', 'edit', edit],
    locked: ['danger', <><strong>Locked after 5 wrong passwords</strong>{u.locked_until ? <> until {fmtDateTime(u.locked_until)}</> : null}. They can’t sign in until you unlock the account or they reset their password.</>, 'Unlock now', 'unlock', edit],
    suspended: ['warning', <><strong>Suspended.</strong> They can’t sign in until an admin activates the account.</>, 'Activate', 'reactivate', edit],
    deactivated: ['info', <><strong>Deactivated.</strong> They can’t sign in. Their past actions stay in the logs under their name.</>, 'Activate', 'reactivate', edit],
  };
  const sb = STATUS_BANNER[u.status];
  // The status banner already offers its fix (Unlock now / Activate) as a button; don't repeat it in the header.
  const bannerAct = sb && !me && sb[4] ? sb[2] : null;
  const headerItems = items.filter((x) => x.label !== bannerAct);
  const BANNER_TIP: Record<'edit' | 'unlock' | 'reactivate', string> = {
    edit: 'Give them a password so they can sign in. Share it with them yourself.',
    unlock: 'Lets them try signing in again straight away. Their password doesn’t change.',
    reactivate: 'Lets them sign in again with their current password and the same role.',
  };

  return (
    <div className={a.page}>
      <Link href="/dashboard/users" className={a.back}><Icon name="arrow-left" size={16} />Users</Link>
      <div className={a.detailHead}>
        <div className={a.detailWho}>
          <span className={a.bigAvatar} aria-hidden="true">{initials(u.name)}</span>
          <div style={{ minWidth: 0 }}>
            <h1 tabIndex={-1}>{u.name}{me ? <span className={a.you}> (you)</span> : null}</h1>
            <p className={a.detailMeta}>{u.email}{u.phone ? ` · ${u.phone}` : ''}</p>
            <div className={a.pills}>
              <StatusPill status={u.status} />
              <span className={a.rolePill} data-tip="Their role decides what they can see and do.">{u.role.name}</span>
            </div>
          </div>
        </div>
        <div className="row">
          {edit && u.status !== 'deactivated' ? <Button icon="edit" onClick={() => void ua.run('edit', u as User)}>Edit</Button> : null}
          {edit && !me && !['deactivated', 'invited'].includes(u.status) ? (
            <Button icon="key" data-tip="Give them a new password. Share it with them yourself; they’re signed out everywhere." onClick={() => void ua.run('edit', u as User)}>Set new password</Button>
          ) : null}
          {[...headerItems.filter((x) => !x.danger), ...headerItems.filter((x) => x.danger)].map((x) => (
            <Button
              key={String(x.label)}
              icon={x.icon}
              variant={x.danger ? 'danger' : 'secondary'}
              data-tip={x.tip}
              onClick={() => x.onSelect?.()}
            >
              {x.label}
            </Button>
          ))}
        </div>
      </div>
      {sb && !me && sb[4] ? (
        <Banner tone={sb[0]} actions={<Button onClick={() => void ua.run(sb[3], u as User)} data-tip={BANNER_TIP[sb[3]]}>{sb[2]}</Button>}>{sb[1]}</Banner>
      ) : sb ? <Banner tone={sb[0]}>{sb[1]}</Banner> : null}
      {me ? <Banner tone="info">{SELF_HINT}</Banner> : null}
      {adminTarget && can('users', 'edit') ? <Banner tone="info">{ADMIN_HINT}</Banner> : null}

      <div className={a.grid2}>
        <Card title="Access">
          <KeyValue items={[['Role', u.role.name], [<>Data they see <InfoTip label="Data they see" tip="Set by their role: all of this client’s records, or only the ones they created." /></>, SCOPE_LABEL[scope]]]} />
          <h3 className={a.subhead}>What this role can do</h3>
          <ul className={a.bullets}>{roleSummary(perms, scope).filter((l) => !l.startsWith('Hidden')).map((l) => <li key={l}>{l}</li>)}</ul>
          {edit && !me && u.status !== 'invited' ? (
            <p style={{ marginTop: 'var(--space-4)' }}><button type="button" className="link-button" onClick={() => void ua.run('role', u as User)} data-tip="Give them a different role. They see the change on their next page load.">Change role</button></p>
          ) : null}
        </Card>
        <Card title="Sign-in">
          <KeyValue
            items={[
              [<>Last sign-in <InfoTip label="Last sign-in" tip="When they last signed in, in Pakistan time." /></>, u.last_sign_in_at ? fmtDateTime(u.last_sign_in_at) : 'Never'],
              [<>Wrong passwords in a row <InfoTip label="Wrong passwords in a row" tip="After 5 wrong passwords in a row the account locks for a while. A good sign-in resets it." /></>, `${u.failed_logins ?? 0}${u.status === 'locked' ? ' (locked)' : ''}`],
              ['Account created', u.created_at ? fmtDate(u.created_at) : u.invited_at ? fmtDate(u.invited_at) : '—'],
            ]}
          />
        </Card>
      </div>

      <Card
        title="Active sessions"
        help="Devices where they are signed in right now."
        flush
        action={edit && data.sessions.some((x) => !x.current) ? <Button onClick={() => void ua.run('sign-out-all', u as User)} data-tip="Signs them out on every device at once. Their password doesn’t change.">Sign out of all devices</Button> : undefined}
      >
        <SessionsTable sessions={data.sessions} empty={u.status === 'invited' ? 'They haven’t signed in yet.' : 'Not signed in on any device.'} />
      </Card>

      <Card title="Recent sign-ins" help="Their latest sign-in attempts, including failed ones, in Pakistan time." flush>
        <SignInsTable rows={data.sign_ins} empty={u.status === 'invited' ? 'They haven’t signed in yet.' : 'No sign-ins yet.'} />
      </Card>

      <PasswordChanges rows={data.password_changes} empty="No password changes yet." />

      {data.activity && data.activity.length ? (
        <Card
          title="Activity"
          action={can('audit') ? <Link href={`/dashboard/audit?q=${encodeURIComponent(u.name)}`} className="label">Full history in the audit trail</Link> : undefined}
        >
          <ol className={a.timeline}>
            {data.activity.map((x) => (
              <li key={x.id}>
                <time dateTime={x.at}>{fmtDateTime(x.at)}</time>
                <strong>{x.action}{x.result !== 'done' ? ` · ${x.result}` : ''}</strong>
                {x.summary ? <span>{x.summary}</span> : null}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
      {ua.dialogs}
    </div>
  );
}

