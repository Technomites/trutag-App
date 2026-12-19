import type { Metadata } from 'next';
import { ShellNotFound } from '../_errors/ErrorViews';

export const metadata: Metadata = { title: 'Page not found' };

/** X_NotFound inside the dashboard shell (unknown /dashboard/... URL, or notFound()). */
export default function DashboardNotFound() {
  return (
    <ShellNotFound homeHref="/dashboard/overview" secondary={{ href: '/dashboard/tags', label: 'Find a tag' }}>
      The link may be old, or the item was removed. Search for a tag by its serial instead.
    </ShellNotFound>
  );
}
