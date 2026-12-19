'use client';
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { Banner, ButtonLink, PageHeader, Tabs } from '@/ui';
import { useMe } from '@/ui/shells/DashboardShell';
import a from '../_admin/admin.module.css';

/**
 * My profile: "Profile & security" (details, password, history) for every signed-in user,
 * plus "Client settings" for roles that can view settings.
 */
export function ProfileTabs({ children }: { children: ReactNode }) {
  const { me, can } = useMe();
  const path = usePathname() || '';
  const onSettings = path.startsWith('/dashboard/profile/settings');
  const tabs = [
    { id: 'profile', label: 'Profile & security', href: '/dashboard/profile' },
    ...(can('settings') ? [{ id: 'settings', label: 'Client settings', href: '/dashboard/profile/settings' }] : []),
  ];
  return (
    <div className={a.page}>
      <PageHeader title="My profile" description="Your details, your password, where you’ve signed in, and this client’s settings." />
      {tabs.length > 1 ? <Tabs label="Profile sections" items={tabs} value={onSettings ? 'settings' : 'profile'} /> : null}
      {me.staff_access && !onSettings ? (
        <Banner tone="info" title="You’re signed in as iinovon staff." actions={<ButtonLink href="/dashboard/overview">Go to overview</ButtonLink>}>
          Profile & security is for this client’s own users. Manage your iinovon account from the console.
        </Banner>
      ) : children}
    </div>
  );
}
