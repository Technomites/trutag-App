import type { Metadata } from 'next';
import { InviteFlow } from '../../(auth-extra)/_components/InviteFlow';

export const metadata: Metadata = { title: 'Welcome to TRUTAG', referrer: 'no-referrer', robots: { index: false, follow: false } };

/** X_SetPassword → X_TwoFactorSetup → X_Recovery → dashboard. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <InviteFlow token={token} />;
}
