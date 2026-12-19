import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

export const metadata: Metadata = { title: 'Page not found' };

// Any /console/... URL with no page: show the 404 inside the console shell (static routes always win over this).
export default function ConsoleMissing() {
  notFound();
}
