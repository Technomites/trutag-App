'use client';
import Link from 'next/link';
import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import s from './ui.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'text';
export type ButtonSize = 'md' | 'lg';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

function classes(variant: ButtonVariant, size: ButtonSize, block?: boolean, extra?: string) {
  return cx(s.btn, s[variant], size === 'lg' && s.btnLg, block && s.btnBlock, extra);
}

/** Spinner (decorative; the busy element carries aria-busy). */
export function Spinner({ size = 'md', label }: { size?: 'md' | 'lg'; label?: string }) {
  return (
    <span className={cx(s.spinner, size === 'lg' && s.spinnerLg)} role={label ? 'status' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Full width. */
  block?: boolean;
  /** Shows spinner + `loadingText` ("Saving…"), keeps width, sets aria-busy and blocks clicks. */
  loading?: boolean;
  loadingText?: string;
  icon?: IconName;
  iconEnd?: IconName;
}

/** Primary (one per view), secondary (outline), danger (red outline), text (underlined link look). */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', block, loading, loadingText, icon, iconEnd, className, children, type = 'button', disabled, onClick, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={classes(variant, size, block, className)}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      disabled={disabled}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      {...rest}
    >
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={16} strokeWidth={2} /> : null}
      <span>{loading && loadingText ? loadingText : children}</span>
      {!loading && iconEnd ? <Icon name={iconEnd} size={16} strokeWidth={2} /> : null}
    </button>
  );
});

export interface ButtonLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  icon?: IconName;
  children: ReactNode;
}

/** A Next <Link> that looks like a Button (for navigation actions such as "New batch"). */
export function ButtonLink({ href, variant = 'secondary', size = 'md', block, icon, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link href={href} className={classes(variant, size, block, className)} {...rest}>
      {icon ? <Icon name={icon} size={16} strokeWidth={2} /> : null}
      <span>{children}</span>
    </Link>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Required accessible name. */
  label: string;
  /** No border. */
  ghost?: boolean;
  size?: number;
}

/** 40×40 (44 on phones) icon-only button. `label` becomes aria-label. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, ghost, size = 18, className, type = 'button', ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} aria-label={label} data-tip={label} className={cx(s.iconBtn, ghost && s.iconBtnGhost, className)} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
});
