import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Child pages set their own titles: re-state the root template so they keep the suffix.
export const metadata: Metadata = { title: { default: 'Key batches', template: '%s · TRUTAG Signal' } };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
