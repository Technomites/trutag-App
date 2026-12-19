'use client';
/** Small pieces for the auth pages around sign-in (/forgot, /reset, /invite, /signed-out, /session-expired). */
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon, PasswordInput, type IconName } from '@/ui';
import s from '@/ui/auth/auth.module.css';
import x from './auth-extra.module.css';

/** Heading block in the auth panel. With `focusKey` (a result/step screen) the h1 takes focus when it appears or the key changes. */
export function AuthHead({ title, sub, eyebrow, icon, tone = 'default', focusKey }: {
  title: ReactNode;
  sub?: ReactNode;
  eyebrow?: string;
  icon?: IconName;
  tone?: 'default' | 'green' | 'warning' | 'danger';
  focusKey?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusKey) ref.current?.focus();
  }, [focusKey]);
  return (
    <div className={s.head}>
      {eyebrow ? <p className="overline green">{eyebrow}</p> : null}
      {icon ? <span className={`${x.icon} ${x[tone]}`} aria-hidden="true"><Icon name={icon} size={22} strokeWidth={2} /></span> : null}
      <h1 ref={ref} tabIndex={-1} className={s.title}>{title}</h1>
      {sub ? <div className={s.sub}>{sub}</div> : null}
    </div>
  );
}

/** New password (live rules) + confirm. */
export function NewPasswordFields({ pw, confirm, onPw, onConfirm, pwError, confirmError, pwLabel = 'New password', confirmLabel = 'Confirm new password', pwHint }: {
  pw: string; confirm: string; onPw: (v: string) => void; onConfirm: (v: string) => void;
  pwError?: string; confirmError?: string; pwLabel?: string; confirmLabel?: string; pwHint?: string;
}) {
  return (
    <>
      <PasswordInput label={pwLabel} name="new-password" showRules size="lg" hint={pwHint} value={pw} onValueChange={onPw} error={pwError} />
      <PasswordInput label={confirmLabel} name="confirm-password" autoComplete="new-password" size="lg" value={confirm} onValueChange={onConfirm} error={confirmError} />
    </>
  );
}

export { s as authStyles };
