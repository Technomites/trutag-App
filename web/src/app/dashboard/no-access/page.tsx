'use client';
import { use, useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { MODULE_LABELS, type Module } from '@/lib/types';
import { NoAccess } from '@/ui';
import { useMe } from '@/ui/shells/DashboardShell';

type SP = Promise<Record<string, string | string[] | undefined>>;

/**
 * X_NoAccess as its own route: /dashboard/no-access?module=key_batches.
 * (Module pages show the same screen in place through <RequirePermission>.) Logs the attempt once.
 */
export default function NoAccessPage({ searchParams }: { searchParams: SP }) {
  const sp = use(searchParams);
  const raw = Array.isArray(sp.module) ? sp.module[0] : sp.module;
  const mod = raw && raw in MODULE_LABELS ? (raw as Module) : null;
  const { me, can, home } = useMe();
  const logged = useRef(false);
  useEffect(() => {
    if (!mod || logged.current || can(mod)) return;
    logged.current = true;
    api('/api/no-access', { method: 'POST', body: { module: mod } }).catch(() => {});
  }, [mod, can]);
  return <NoAccess roleName={me.role.name} moduleLabel={mod ? MODULE_LABELS[mod] : undefined} homeHref={home} />;
}
