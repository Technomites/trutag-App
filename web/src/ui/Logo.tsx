import s from './ui.module.css';

export interface LogoProps {
  /** Rendered width in px (height follows the 108:30 ratio). Default 100. */
  width?: number;
  /** Accessible name. Pass '' when a parent link already names it. */
  label?: string;
  className?: string;
}

/** iinovon TRUTAG mark: two green "i" stems with dots, "iinovon" word, green "TRUTAG" underline word. */
export function Logo({ width = 100, label = 'iinovon TRUTAG', className }: LogoProps) {
  const height = Math.round((width * 30) / 108);
  return (
    <svg
      className={[s.logo, className].filter(Boolean).join(' ')}
      width={width}
      height={height}
      viewBox="0 0 108 30"
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <circle className={s.logoMark} cx="4.5" cy="4.5" r="4" />
      <circle className={s.logoMark} cx="15.5" cy="4.5" r="4" />
      <rect className={s.logoMark} x="1" y="11" width="7" height="19" />
      <rect className={s.logoMark} x="12" y="11" width="7" height="19" />
      <text x="27" y="20" className={s.logoWord}>iinovon</text>
      <text x="27.5" y="29.5" className={s.logoSub}>TRUTAG</text>
    </svg>
  );
}
