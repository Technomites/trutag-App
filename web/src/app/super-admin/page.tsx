import type { Metadata } from 'next';
import { AuthFlow } from '@/ui/auth/AuthFlow';

export const metadata: Metadata = { title: { absolute: 'Sign in · iinovon Console' }, description: 'iinovon staff sign-in for the TRUTAG console.', robots: { index: false, follow: false } };

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

/** Super Admin console sign-in at /super-admin (X_SA_Login, X_SA_Code). Operators finish setup here too. */
export default async function SuperAdminLoginPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  return (
    <AuthFlow
      realm="console"
      apiBase="/console/api"
      title="iinovon console"
      subtitle="For iinovon staff only. Brands sign in at their own TRUTAG dashboard."
      homePath="/console/overview"
      forgotNote="Forgot your password? Another Super Admin can send you a reset link from iinovon team."
      next={one(sp.next)}
      expired={one(sp.expired) === '1'}
    />
  );
}
