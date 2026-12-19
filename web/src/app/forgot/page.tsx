import type { Metadata } from 'next';
import { ForgotFlow } from '../(auth-extra)/_components/ForgotFlow';

export const metadata: Metadata = { title: 'Reset your password', description: 'Get a link to set a new TRUTAG dashboard password.', robots: { index: false, follow: false } };

/** X_Forgot / X_ForgotSent (phone: X_M_Forgot / X_M_ForgotSent). */
export default function ForgotPage() {
  return <ForgotFlow />;
}
