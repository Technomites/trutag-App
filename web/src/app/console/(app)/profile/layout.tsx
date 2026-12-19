import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'My profile' };

export default function ProfileLayout({ children }: { children: ReactNode }) {
  return children;
}
