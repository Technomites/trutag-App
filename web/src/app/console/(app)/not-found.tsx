import type { Metadata } from 'next';
import { ShellNotFound } from '../../_errors/ErrorViews';

export const metadata: Metadata = { title: 'Page not found' };

/** 404 inside the console shell (unknown /console/... URL, or notFound()). */
export default function ConsoleNotFound() {
  return (
    <ShellNotFound homeHref="/console/overview" secondary={{ href: '/console/clients', label: 'Find a client' }}>
      The link may be old, or the item was removed. Open it again from the menu.
    </ShellNotFound>
  );
}
