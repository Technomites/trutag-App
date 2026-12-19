import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// The catch-all only ever renders the dashboard 404, whose own metadata does not reach the tab title.
export const metadata: Metadata = { title: 'Page not found' };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
