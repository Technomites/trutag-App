// Building blocks shared by the customer pages. No hooks: usable from server and client pages.
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { Logo, ThemeToggle } from '@/ui';
import { onColorFor } from '@/ui/shells/PublicShell';
import { withFrom } from './token';
import s from './public.module.css';

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

/** "Real results only come from verify.iinovontrutag.com · How to check" (docs/05). */
export function TrustFooter({ from, showHelp = true, extra }: { from?: string | null; showHelp?: boolean; extra?: ReactNode }) {
  return (
    <footer>
      {extra}
      <p className={s.trust}>
        Real results only come from{' '}
        {/* The address and "· How to check" stay together on one line (no "·" left dangling at a line end). */}
        <span className={s.trustTail}>
          <strong>verify.iinovontrutag.com</strong>
          {showHelp ? (
            <>
              {' · '}
              <Link href={withFrom('/help', from)}>How to check</Link>
            </>
          ) : null}
        </span>
      </p>
    </footer>
  );
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Client colour for one subtree (docs/04 "Client branding"): replaces --brand, and --on-brand only when white
 * reads better. (Not PublicShell's `brand` prop: passing 'var(--on-brand)' there makes the custom property
 * reference itself, which CSS treats as invalid, so dark text on a light client colour would be lost.)
 */
export function brandStyle(color: string | null | undefined): CSSProperties | undefined {
  if (!color || !HEX.test(color)) return undefined;
  const on = onColorFor(color);
  return { '--brand': color, '--brand-hover': color, ...(on.startsWith('var(') ? {} : { '--on-brand': on }) } as CSSProperties;
}

/** Decorative signal arcs (half rings) behind a result header. */
export function Arcs({ className, rings = 9, height = 300 }: { className?: string; rings?: number; height?: number }) {
  const w = 390;
  const cx0 = w / 2;
  const paths = Array.from({ length: rings }, (_, i) => {
    const r = 40 + i * 26;
    const opacity = (0.3 - i * (0.24 / Math.max(1, rings - 1))).toFixed(2);
    return <path key={i} d={`M${cx0 - r} ${height} A${r} ${r} 0 0 1 ${cx0 + r} ${height}`} fill="none" stroke="currentColor" strokeWidth={1.5} opacity={opacity} style={{ animationDelay: `${i * 80}ms` }} />;
  });
  return (
    <svg className={className} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
      {paths}
    </svg>
  );
}

export type HeadTone = 'brand' | 'not_genuine' | 'link_used';

/** Full-width coloured result block: logo bar, eyebrow, 52/700 headline, one-line meaning. */
export function ResultHead({
  tone, eyebrow, headline, meaning, logo, brand,
}: { tone: HeadTone; eyebrow: string; headline: string; meaning: ReactNode; logo?: ReactNode; brand?: CSSProperties }) {
  // Genuine uses the client colour (PublicShell sets --brand / --on-brand); the others use the fixed result tokens, black text.
  const style = (tone === 'brand'
    ? { '--head-bg': 'var(--brand)', '--head-ink': 'var(--on-brand)' }
    : tone === 'not_genuine'
      ? { '--head-bg': 'var(--result-not-genuine)', '--head-ink': 'var(--on-brand)' }
      : { '--head-bg': 'var(--result-link-used)', '--head-ink': 'var(--on-brand)' }) as CSSProperties;
  if (tone === 'brand' && brand) Object.assign(style, brand);
  return (
    <section className={s.head} style={style} aria-labelledby="result-title">
      <Arcs className={cx(s.arcs, s.arcsHead)} />
      <div className={s.headBar}>
        {logo ?? <Logo width={93} />}
        <ThemeToggle />
      </div>
      <p className={s.eyebrow}>{eyebrow}</p>
      <h1 id="result-title" className={s.headline} tabIndex={-1}>{headline}</h1>
      <p className={s.meaning}>{meaning}</p>
    </section>
  );
}

/** Neutral page shown when a result link is reopened or a check could not finish (X_Verify_TapAgain). */
export function TapAgainContent({ error, retry }: { error?: boolean; retry?: ReactNode }) {
  return (
    <div className={s.tapAgain}>
      <Arcs className={s.tapAgainArcs} rings={10} height={420} />
      <h1 className={s.tapAgainTitle}>Tap the tag again to check this product.</h1>
      {error ? (
        <p role="status" className={s.bodyLg}>
          We couldn’t finish the check just now. Wait a moment, then tap the tag again.
        </p>
      ) : null}
      {error && retry ? retry : null}
      <p className={cx(s.bodyLg, s.muted)} style={{ maxWidth: 320 }}>
        Results show once, right after a tap. Hold the top of your phone against the round TRUTAG label.
      </p>
      <Link href="/help" className={cx(s.action, s.actionOutline)} style={{ marginTop: 'var(--space-2)' }}>
        How to check a product
      </Link>
    </div>
  );
}

/** "← Back to result" (44 px target). */
export function BackLink({ href, children = 'Back to result' }: { href: string; children?: ReactNode }) {
  return (
    <Link href={href} className={s.back}>
      <span aria-hidden="true">←</span> {children}
    </Link>
  );
}

/** Square check mark used on the confirmation screens. */
export function DoneMark() {
  return (
    <span className={s.doneMark} aria-hidden="true">
      <svg width="36" height="36" viewBox="0 0 36 36" focusable="false">
        <path d="M8 19l7 7 13-14" fill="none" stroke="currentColor" strokeWidth={4} />
      </svg>
    </span>
  );
}

export { s as styles };
