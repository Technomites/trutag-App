import { notFound } from 'next/navigation';

// Any /dashboard/... URL with no page: show the 404 inside the dashboard shell (static routes always win over this).
export default function DashboardMissing() {
  notFound();
}
