import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Backups' };

export default function BackupsLayout({ children }: { children: ReactNode }) {
  return children;
}
