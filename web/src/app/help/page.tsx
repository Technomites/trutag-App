import type { Metadata } from 'next';
import { PublicShell } from '@/ui/shells/PublicShell';
import { BackLink, TrustFooter, cx, styles as s } from '../(public)/_components/parts';
import { backToResult, isToken } from '../(public)/_components/token';

export const metadata: Metadata = {
  title: 'How to check a product',
  description: 'Tap the round TRUTAG label with your phone to check a product is real. What Genuine, Not genuine and Link already used mean.',
};

const STEPS: Array<[string, string]> = [
  ['Find the round TRUTAG label', 'It is on the product or its box, usually with the TRUTAG mark.'],
  ['Hold your phone near it', 'Touch the top of the phone to the label. No app needed; NFC must be on.'],
  ['Read the result', 'It opens at verify.iinovontrutag.com. Any other address is fake.'],
];

const MEANINGS: Array<[string, string, string]> = [
  ['Genuine', 'A real product. Its tag passed the check.', s.swGenuine],
  ['Not genuine', 'The tag failed. Don’t trust the product.', s.swNot],
  ['Link already used', 'You opened a copied link. Tap the tag itself.', s.swUsed],
];

// X_Help. `?from=<token>` gives a Back link to the result the customer came from.
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const { from } = await searchParams;
  const token = isToken(from) ? from : null;
  return (
    <PublicShell hideTrust>
      <div className={s.page}>
        <div className={cx(s.body)} style={{ gap: 0, paddingTop: 'var(--space-1)' }}>
          {token ? <BackLink href={backToResult(token)}>Back</BackLink> : null}
          <h1 className={s.title} style={{ marginTop: 'var(--space-2)' }}>How to check a product</h1>
          <ol className={s.helpSteps}>
            {STEPS.map(([title, text], i) => (
              <li key={title} className={s.helpStep}>
                <span className={s.helpNum} aria-hidden="true">{i + 1}</span>
                <span>
                  <strong><span className="visually-hidden">Step {i + 1}: </span>{title}</strong>
                  <span>{text}</span>
                </span>
              </li>
            ))}
          </ol>
          <h2 className={s.sectionTitle} style={{ margin: 'var(--space-5) 0 var(--space-1)' }}>What the results mean</h2>
          <ul className={s.meanings}>
            {MEANINGS.map(([name, text, sw]) => (
              <li key={name} className={s.meaningRow}>
                <span className={cx(s.swatch, sw)} aria-hidden="true" />
                <span><strong style={{ fontWeight: 500 }}>{name}</strong> · <span className={s.muted}>{text}</span></span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <TrustFooter
        showHelp={false}
        extra={
          <nav aria-label="More" className={s.trustLinks}>
            <a href="https://www.iinovontrutag.com/contact" rel="noopener">Contact</a>
            <a href="https://www.iinovontrutag.com/privacy" rel="noopener">Privacy</a>
          </nav>
        }
      />
    </PublicShell>
  );
}
