import type { Metadata } from 'next';
import { ResetFlow } from '../../(auth-extra)/_components/ResetFlow';

export const metadata: Metadata = { title: 'Set a new password', referrer: 'no-referrer', robots: { index: false, follow: false } };

/** X_Reset / X_ResetDone / X_ResetExpired (phone: X_M_Reset / X_M_ResetDone / X_M_ResetExpired). */
export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <ResetFlow token={token} />;
}
