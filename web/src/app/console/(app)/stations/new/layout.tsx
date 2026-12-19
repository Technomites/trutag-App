import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = { title: 'Add station' };

export default function AddStationLayout({ children }: { children: ReactNode }) {
  return children;
}
