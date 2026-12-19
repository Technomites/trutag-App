import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { Logo } from '../Logo';
import { ThemeToggle } from '../Nav';
import s from './shells.module.css';

export interface PublicShellProps {
  children: ReactNode;
  /** Replace the top bar (e.g. a full-bleed result header). Default: iinovon logo + theme toggle. */
  header?: ReactNode;
  /** Hide the trust footer. */
  hideTrust?: boolean;
  /** Client branding: sets --brand / --brand-hover / --on-brand for this page only. */
  brand?: { color: string; onColor: string } | null;
}

/** Customer pages: phone-first 390 px centred column + trust footer. */
export function PublicShell({ children, header, hideTrust, brand }: PublicShellProps) {
  const style = brand ? ({ '--brand': brand.color, '--brand-hover': brand.color, '--on-brand': brand.onColor } as CSSProperties) : undefined;
  return (
    <div className={s.public} style={style}>
      <div className={s.publicCol}>
        {header ?? (
          <header className={s.publicTop}>
            <Logo width={93} />
            <ThemeToggle />
          </header>
        )}
        <main id="main" className={s.publicMain}>{children}</main>
        {hideTrust ? null : (
          <footer className={s.trust}>
            Real results only come from <strong>verify.iinovontrutag.com</strong> · <Link href="/help">How to check</Link>
          </footer>
        )}
      </div>
    </div>
  );
}

/** Black (#0B0204, the token's on-brand value) or white text for a background colour, by WCAG contrast (docs/04 "Client branding"). */
export function onColorFor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#0B0204';
  const n = parseInt(m[1], 16);
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  const black = (L + 0.05) / 0.05, white = 1.05 / (L + 0.05);
  return black >= white ? '#0B0204' : '#FFFFFF';
}
