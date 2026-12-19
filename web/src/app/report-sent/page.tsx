import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicShell } from '@/ui/shells/PublicShell';
import { DoneMark, TrustFooter, cx, styles as s } from '../(public)/_components/parts';

export const metadata: Metadata = { title: 'Report sent', robots: { index: false, follow: false } };

// X_ReportSent.
export default function ReportSentPage() {
  return (
    <PublicShell hideTrust>
      <div className={s.page}>
        <div className={s.done} role="status">
          <DoneMark />
          <h1 className={s.doneTitle}>Report sent</h1>
          <p className={cx(s.bodyLg, s.muted)}>Thank you. Your report on this product has been sent to the brand.</p>
          <p className={s.bodyLg}>If you left a mobile number, the brand may call you about it.</p>
        </div>
        <div className={s.doneActions}>
          <Link href="/help" className={cx(s.action, s.actionOutline)} style={{ width: '100%' }}>How TRUTAG works</Link>
        </div>
      </div>
      <TrustFooter showHelp={false} />
    </PublicShell>
  );
}
