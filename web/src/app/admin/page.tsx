import type { Metadata } from 'next';
import { AuthFlow } from '@/ui/auth/AuthFlow';

export const metadata: Metadata = { title: 'Sign in', description: 'Sign in to the TRUTAG dashboard for your brand.', robots: { index: false, follow: false } };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/** Client sign-in at /admin (X_Login …). Honours ?next= and ?expired=1. */
export default async function ClientLoginPage({ searchParams }: { searchParams: SP }) {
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
      expired={one(sp.expired) === '1'}
    />
  );
}
