import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'New client' };

export default function NewClientLayout({ children }: { children: ReactNode }) {
  return children;
}
