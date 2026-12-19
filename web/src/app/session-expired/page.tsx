import type { Metadata } from 'next';
import { AuthFlow } from '@/ui/auth/AuthFlow';

export const metadata: Metadata = { title: 'Sign in again', robots: { index: false, follow: false } };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/**
 * X_SessionExpired: "You were signed out" + sign-in form; after sign-in returns to `?next=` (same page).
 * Reuses the kit's AuthFlow in its expired mode (the same thing /admin?expired=1 shows).
 */
export default async function SessionExpiredPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <AuthFlow
      realm="client"
      apiBase="/api"
      title="Sign in"
      subtitle="TRUTAG dashboard for your brand."
      homePath="/dashboard/overview"
      forgotHref="/forgot"
      footerNote="New here? Ask your Client admin to create your account."
      next={one(sp.next)}
      expired
    />
  );
}
