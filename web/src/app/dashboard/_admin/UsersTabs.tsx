'use client';
import { Tabs } from '@/ui';
import { useMe } from '@/ui/shells/DashboardShell';

/** Users and Roles share one sidebar item; these tabs switch between them. */
export function UsersTabs({ value }: { value: 'users' | 'roles' }) {
  const { can } = useMe();
  const items = [
    ...(can('users') ? [{ id: 'users', label: 'Users', href: '/dashboard/users' }] : []),
    ...(can('roles') ? [{ id: 'roles', label: 'Roles', href: '/dashboard/users/roles' }] : []),
  ];
  return items.length > 1 ? <Tabs label="Users and roles" items={items} value={value} /> : null;
}
