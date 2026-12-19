import type { Metadata } from 'next';
import { SignedOut } from '../(auth-extra)/_components/SignedOut';

export const metadata: Metadata = { title: 'Signed out', robots: { index: false, follow: false } };

/** X_SignedOut. */
export default function SignedOutPage() {
  return <SignedOut />;
}
