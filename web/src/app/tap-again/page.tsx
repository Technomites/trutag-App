import type { Metadata } from 'next';
import { PublicShell } from '@/ui/shells/PublicShell';
import { TapAgainContent, TrustFooter } from '../(public)/_components/parts';

export const metadata: Metadata = { title: 'Tap again', robots: { index: false, follow: false } };

// X_Verify_TapAgain. `?error=1` when the check itself could not finish (API unreachable).
export default async function TapAgainPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  return (
    <PublicShell hideTrust>
      <TapAgainContent error={error === '1'} />
      <TrustFooter showHelp={false} />
    </PublicShell>
  );
}
