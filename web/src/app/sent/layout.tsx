import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Metadata for a client page (client components can't export it). Never indexed: these pages are per-tap.
export const metadata: Metadata = { title: 'Warranty registered', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
