'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type ApiError } from '@/lib/api';
import type { ConsoleMe } from '@/lib/types';
import { ErrorState } from '../Feedback';
import { Spinner } from '../Button';
import { AppShell, type NavGroup } from './AppShell';
import s from './shells.module.css';

interface ConsoleMeCtx { me: ConsoleMe | null; reload: () => Promise<void>; signOut: () => Promise<void> }
const Ctx = createContext<ConsoleMeCtx | null>(null);

/** Signed-in Super Admin. Only valid inside the console shell (children render after /me loads). */
export function useConsoleMe(): { me: ConsoleMe; reload: () => Promise<void>; signOut: () => Promise<void> } {
  const c = useContext(Ctx);
  if (!c || !c.me) throw new Error('useConsoleMe must be used inside <ConsoleShell>');
  return c as { me: ConsoleMe; reload: () => Promise<void>; signOut: () => Promise<void> };
}

const NAV: NavGroup[] = [{
  items: [
    { href: '/console/overview', label: 'Overview', icon: 'overview', tip: 'Numbers across all clients: tags, taps and alerts' },
    { href: '/console/clients', label: 'Clients', icon: 'clients', tip: 'Brands using TRUTAG: add, edit, pause, view as client' },
    { href: '/console/industries', label: 'Industries', icon: 'industries', tip: 'The list of industries a client can belong to' },
    { href: '/console/stations', label: 'Stations', icon: 'stations', tip: 'Encoding PCs that write NFC labels' },
    { href: '/console/team', label: 'iinovon team', icon: 'team', tip: 'Super Admins and operators at iinovon' },
    { href: '/console/email-settings', label: 'Email settings', icon: 'mail', tip: 'Mail server for password reset links, alerts, daily summaries and test emails' },
    { href: '/console/backups', label: 'Backups', icon: 'download', tip: 'Back up, import, restore and schedule the database' },
    { href: '/console/audit', label: 'Audit trail', icon: 'audit', tip: 'Every change made in the console, who did it and when' },
    { href: '/console/profile', label: 'My profile', icon: 'profile', tip: 'Your details, password and sign-in history' },
    { href: '/console/help', label: 'Help guide', icon: 'help', tip: 'How to use the Super Admin console, step by step' },
  ],
}];

/** Super Admin console layout: loads /console/api/me once, sidebar ≥900 / top bar below. */
export function ConsoleShell({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<ConsoleMe | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const reload = useCallback(async () => {
    setError(null);
    try { setMe(await api<ConsoleMe>('/console/api/me')); }
    catch (e) { setError(e as ApiError); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const signOut = useCallback(async () => {
    try { await api('/console/api/auth/sign-out', { method: 'POST', redirectOn401: false }); } catch { /* signed out anyway */ }
    window.location.assign('/super-admin');
  }, []);

  return (
    <Ctx.Provider value={{ me, reload, signOut }}>
      <AppShell
        homeHref="/console/overview"
        contextLabel="iinovon console"
        contextGreen
        groups={NAV}
        account={me ? {
          name: me.name,
          role: 'Super Admin',
          items: [
            { label: 'My profile', icon: 'profile', href: '/console/profile' },
            { label: 'Sign out', icon: 'logout', onSelect: () => void signOut() },
          ],
        } : null}
      >
        {me ? children : error ? (
          <ErrorState title="We couldn’t load the console." onRetry={() => void reload()}>{error.message}</ErrorState>
        ) : (
          <div className={s.loadingCenter} aria-busy="true"><Spinner size="lg" label="Loading" /></div>
        )}
      </AppShell>
    </Ctx.Provider>
  );
}
