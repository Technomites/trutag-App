'use client';

// X_Sent: warranty registered.
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { PublicShell } from '@/ui/shells/PublicShell';
import { readWarrantySent, type WarrantySent } from '../(public)/_components/result-store';
import { DoneMark, TapAgainContent, TrustFooter, cx, styles as s } from '../(public)/_components/parts';
import { useFromResult } from '../(public)/_components/useFromResult';

/** "03001234567" → "0300 1234567" */
const showMobile = (m: string) => {
  const d = m.replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 4)} ${d.slice(4)}` : m;
};

export default function SentPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const { from } = use(searchParams);
  const { token, ready, payload } = useFromResult(from);
  const [sent, setSent] = useState<WarrantySent | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => { setSent(token ? readWarrantySent(token) : null); setChecked(true); }, [token]);

  const product = payload?.product?.name;
  const serial = payload?.tag?.serial;
  const period = payload?.product?.details.find((d) => /warranty/i.test(d.label))?.value;
  const client = payload?.client?.name || 'The brand';

  let cover = 'Your warranty is registered. Keep this page or a screenshot.';
  if (ready && product) {
    const what = `Your ${product}${serial ? ` (${serial})` : ''}`;
    cover = period
      ? `${what} is covered for ${period} from the date you bought it. Keep this page or a screenshot.`
      : `${what} is registered for its warranty. Keep this page or a screenshot.`;
  }

  // Opened directly (no registration made in this tab): don't claim a warranty was registered.
  if (checked && ready && !sent) {
    return (
      <PublicShell hideTrust>
        <TapAgainContent />
        <TrustFooter showHelp={false} />
      </PublicShell>
    );
  }

  return (
    <PublicShell hideTrust>
      <div className={s.page}>
        <div className={s.done} role="status">
          <DoneMark />
          <h1 className={s.doneTitle}>Warranty registered</h1>
          <p className={cx(s.bodyLg, s.muted)}>{cover}</p>
          {sent?.mobile ? <p className={s.bodyLg}>{client} has your mobile number {showMobile(sent.mobile)} for this warranty.</p> : null}
        </div>
        <div className={s.doneActions}>
          <Link href="/help" className={cx(s.action, s.actionOutline)} style={{ width: '100%' }}>How TRUTAG works</Link>
        </div>
      </div>
      <TrustFooter showHelp={false} />
    </PublicShell>
  );
}
