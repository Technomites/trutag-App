'use client';
import type { CSSProperties } from 'react';
import { Logo } from '@/ui';
import s from './console.module.css';

/**
 * Text colour on a client's brand colour: black or white, whichever passes 4.5:1 (docs/01 Branding).
 * These two values are not theme tokens on purpose: the customer page header does not follow the
 * console's dark/light theme, so the contrast pair is fixed (black = --on-brand).
 */
const ON_DARK = 'var(--on-brand)';
const ON_LIGHT = '#FFFFFF';

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}

/** true when black text reads better than white on `hex`. */
export function prefersDarkText(hex: string): boolean {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return true;
  const L = luminance(hex);
  // Contrast with black (#0B0204 ≈ 0.0007) vs white (1.0).
  return (L + 0.05) / 0.0507 >= 1.05 / (L + 0.05);
}

export function onBrand(hex: string): string {
  return prefersDarkText(hex) ? ON_DARK : ON_LIGHT;
}

/** The colour swatch shown in tables ("iinovon theme" / "#1F4FD8"). */
export function Swatch({ color }: { color: string }) {
  return <span className={s.swatch} style={{ background: color }} aria-hidden="true" />;
}

/**
 * Live preview of the customer "Genuine" result header in the chosen brand colour,
 * with the client logo and a sample button.
 */
export function BrandPreview({ color, logo, brandName }: { color: string; logo: string | null; brandName: string }) {
  const ok = /^#[0-9a-f]{6}$/i.test(color);
  const bg = ok ? color : 'var(--brand)';
  const fg = ok ? onBrand(color) : 'var(--on-brand)';
  const style = { '--pv-bg': bg, '--pv-fg': fg } as CSSProperties;
  return (
    <figure className={s.preview} style={style} aria-label="Preview of the customer result page">
      <div className={s.previewLogo}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <img src={logo} alt={`${brandName || 'Brand'} logo`} /> : <Logo width={96} label="iinovon logo" />}
      </div>
      <div className={s.previewHead}>
        <p className={s.previewEyebrow}>TRUTAG checked this tag</p>
        <p className={s.previewTitle}>Genuine</p>
        <p className={s.previewText}>{(brandName.trim() || 'Your brand') + ' · Product'}</p>
      </div>
      <div className={s.previewBody}>
        <span className={s.previewBtn}>Register warranty</span>
      </div>
      <figcaption className="caption muted">
        Customers see this after a tap. Text is {prefersDarkText(ok ? color : '#66B846') ? 'black' : 'white'} so it stays readable.
      </figcaption>
    </figure>
  );
}
