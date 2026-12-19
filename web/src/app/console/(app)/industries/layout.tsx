import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Industries' };

export default function IndustriesLayout({ children }: { children: ReactNode }) {
  return children;
}
