import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// A plain string title would drop the console template for the nested page (new), so re-declare it.
export const metadata: Metadata = { title: { default: 'Stations', template: '%s · iinovon Console' } };

export default function StationsLayout({ children }: { children: ReactNode }) {
  return children;
}
