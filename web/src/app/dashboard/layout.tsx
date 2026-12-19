import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { DashboardShell } from '@/ui/shells/DashboardShell';

/** Signed-in client area: keep it out of search engines. */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <DashboardShell>{children}</DashboardShell>;
}
