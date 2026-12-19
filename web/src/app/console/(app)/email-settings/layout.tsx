import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Email settings' };

export default function EmailSettingsLayout({ children }: { children: ReactNode }) {
  return children;
}
