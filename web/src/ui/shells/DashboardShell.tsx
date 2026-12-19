'use client';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, type ApiError } from '@/lib/api';
import { MODULE_ACTIONS, MODULE_LABELS, type Action, type ClientMe, type Module } from '@/lib/types';
import { Spinner } from '../Button';
import { ErrorState } from '../Feedback';
import { NoAccess } from '../NoAccess';
import { AppShell, type NavGroup, type NavItem } from './AppShell';
import s from './shells.module.css';

interface MeCtx {
  me: ClientMe;
  /** can('products', 'create') */
  can: (module: Module, action?: Action) => boolean;
  reload: () => Promise<void>;
  /** Client admin or iinovon staff: the only people who can manage Client admins or grant beyond their own access. */
  isAdmin: boolean;
  /** First page this role can open (Overview, else the first allowed area, else My profile). */
  home: string;
  /** Update the Alerts badge without refetching. */
  setOpenAlerts: (n: number) => void;
  signOut: (to?: string) => Promise<void>;
}
const Ctx = createContext<MeCtx | null>(null);

/** Signed-in client user + permission check. Only inside <DashboardShell> (children render after /api/me). */
export function useMe(): MeCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useMe must be used inside <DashboardShell>');
  return c;
}

const ITEMS: Array<NavItem & { module: Module }> = [
  { module: 'overview', href: '/dashboard/overview', label: 'Overview', icon: 'overview', tip: 'Taps, results and what needs a look' },
  { module: 'products', href: '/dashboard/products', label: 'Products', icon: 'products', tip: 'What you sell and the details customers see' },
  { module: 'batches', href: '/dashboard/batches', label: 'Batches', icon: 'batches', tip: 'Production runs: how many tags for which product' },
  { module: 'tags', href: '/dashboard/tags', label: 'Tags', icon: 'tags', tip: 'Every encoded NFC label and its tap history' },
  { module: 'scans', href: '/dashboard/scans', label: 'Scans', icon: 'scans', tip: 'Every customer tap: when, where and the result' },
  { module: 'alerts', href: '/dashboard/alerts', label: 'Alerts', icon: 'alerts', tip: 'Not genuine and reused-link taps to check' },
];
const ADMIN: Array<NavItem & { module: Module }> = [
  { module: 'users', href: '/dashboard/users', label: 'Users', icon: 'users', tip: 'People who can sign in, and their roles' },
  { module: 'key_batches', href: '/dashboard/key-batches', label: 'Key batches', icon: 'key', tip: 'Secret key sets that sign your tags' },
  { module: 'audit', href: '/dashboard/audit', label: 'Audit trail', icon: 'audit', tip: 'Every change made by your team' },
];

/** Pages that still render (with a demo user) when /api/me fails, so the UI kit can be checked without the API. */
const PREVIEW_PATHS = new Set(['/dashboard/design-system']);
const DEMO_ME: ClientMe = {
  id: 0, name: 'Design preview', email: 'preview@example.com', phone: null, role: { id: 0, name: 'Client admin' },
  permissions: MODULE_ACTIONS, scope: 'all', client: { id: 0, name: 'iinovon', code: 'IIN', theme_color: null, logo_url: null },
  staff_access: null, two_factor: true, open_alerts: 3,
};

/** Client dashboard layout: loads /api/me, hides nav the role can't view, staff banner, account menu. */
export function DashboardShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '';
  const [me, setMe] = useState<ClientMe | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    try { setMe(await api<ClientMe>('/api/me', { redirectOn401: !PREVIEW_PATHS.has(window.location.pathname) })); }
    catch (e) {
      if (PREVIEW_PATHS.has(window.location.pathname)) setMe(DEMO_ME);
      else setError(e as ApiError);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { if (error && PREVIEW_PATHS.has(pathname)) setMe(DEMO_ME); }, [error, pathname]);

  const signOut = useCallback(async (to = '/signed-out') => {
    try { await api('/api/auth/sign-out', { method: 'POST', redirectOn401: false }); } catch { /* signed out anyway */ }
    window.location.assign(to);
  }, []);

  const can = useCallback((module: Module, action: Action = 'view') => !!me?.permissions?.[module]?.includes(action), [me]);
  const isAdmin = !!me && (!!me.staff_access || !!(me.role as { locked?: boolean }).locked);
  const home = me ? ([...ITEMS, ...ADMIN].find((i) => can(i.module))?.href ?? (can('roles') ? '/dashboard/users/roles' : '/dashboard/profile')) : '/dashboard/overview';
  const setOpenAlerts = useCallback((n: number) => setMe((m) => (m ? { ...m, open_alerts: n } : m)), []);

  // Roles live under Users (tabs). Someone who can see roles but not users still gets a link to them.
  const usersItem = me && !can('users') && can('roles') ? [{ module: 'roles' as Module, href: '/dashboard/users/roles', label: 'Roles', icon: 'roles' as const, tip: 'What each role can see and do' }] : [];
  const pick = (list: Array<NavItem & { module: Module }>) => list.filter((i) => can(i.module, 'view')).map(({ module, ...i }) =>
    module === 'alerts' && me?.open_alerts ? { ...i, badge: me.open_alerts, badgeLabel: `${me.open_alerts} open` } : i);
  // My profile sits under Audit trail for everyone; the client's settings are a tab inside it.
  const groups: NavGroup[] = me ? [{ items: pick(ITEMS) }, { heading: 'Admin', items: [...pick(usersItem), ...pick(ADMIN), { href: '/dashboard/profile', label: 'My profile', icon: 'profile', tip: 'Your details, password, history and client settings' }, { href: '/dashboard/help', label: 'Help guide', icon: 'help', tip: 'How to use TRUTAG, step by step' }] }] : [];

  const banner = me?.staff_access ? (
    <>
      <p>
        <strong>iinovon staff view.</strong> You’re viewing {me.client.name} as iinovon Super Admin {me.staff_access.staff_name}. Full access. Everything you do is logged.
      </p>
      <button type="button" className={s.staffBtn} onClick={() => void signOut(`/console/clients/${me.client.id}`)}>Back to console</button>
    </>
  ) : null;

  return (
    <AppShell
      homeHref={home}
      contextLabel="Client"
      contextName={me?.client.name}
      groups={groups}
      banner={banner}
      account={me ? {
        name: me.name,
        role: me.role.name,
        items: [
          { label: 'My profile', icon: 'profile', href: '/dashboard/profile' },
          { label: 'Sign out', icon: 'logout', onSelect: () => void signOut() },
        ],
      } : null}
    >
      {me ? (
        <Ctx.Provider value={{ me, can, isAdmin, home, reload, setOpenAlerts, signOut }}>{children}</Ctx.Provider>
      ) : error ? (
        <ErrorState title="We couldn’t load your dashboard." onRetry={() => void reload()}>{error.message}</ErrorState>
      ) : (
        <div className={s.loadingCenter} aria-busy="true"><Spinner size="lg" label="Loading" /></div>
      )}
    </AppShell>
  );
}

/**
 * Wrap a dashboard page: renders the No access screen (and logs it via POST /api/no-access)
 * when the role lacks `action` (default view) on `module`.
 */
export function RequirePermission({ module, action = 'view', children }: { module: Module; action?: Action; children: ReactNode }) {
  const { me, can, home } = useMe();
  const allowed = can(module, action);
  const logged = useRef(false);
  useEffect(() => {
    if (allowed || logged.current) return;
    logged.current = true;
    api('/api/no-access', { method: 'POST', body: { module } }).catch(() => {});
  }, [allowed, module]);
  if (allowed) return <>{children}</>;
  return <NoAccess roleName={me.role.name} moduleLabel={MODULE_LABELS[module]} homeHref={home} />;
}
