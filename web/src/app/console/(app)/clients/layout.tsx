import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// A plain string title would drop the console template for the nested pages (new, [id]), so re-declare it.
export const metadata: Metadata = { title: { default: 'Clients', template: '%s · iinovon Console' } };

export default function ClientsLayout({ children }: { children: ReactNode }) {
  return children;
}
