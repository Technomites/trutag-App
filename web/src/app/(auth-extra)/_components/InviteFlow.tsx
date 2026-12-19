'use client';
/**
 * Invitation (F7): choose a password → signed in → dashboard. Sign-in is password-only (no two-factor).
 * 410 → invitation expired.
 */
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import { Banner, Button, ErrorState, Spinner } from '@/ui';
import { AuthLayout } from '@/ui/auth/AuthFlow';
import { AuthHead, NewPasswordFields, authStyles as s } from './AuthBits';
import x from './auth-extra.module.css';

interface Invitation { name: string; email: string; client_name: string }
type Step = 'checking' | 'password' | 'redirecting' | 'expired' | 'error';
interface Values { password: string; confirm: string }

export function InviteFlow({ token }: { token: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<Step>('checking');
  const [inv, setInv] = useState<Invitation | null>(null);
  const [checkErr, setCheckErr] = useState<string | null>(null);
  const [goneMsg, setGoneMsg] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({ password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const check = useCallback(async () => {
    setStep('checking'); setCheckErr(null);
    try {
      setInv(await api<Invitation>(`/api/auth/invitation/${encodeURIComponent(token)}`, { redirectOn401: false }));
      setStep('password');
    } catch (e) {
      if (isApiError(e) && (e.status === 410 || e.status === 404)) { setGoneMsg(e.message); setStep('expired'); }
      else { setCheckErr(messageOf(e)); setStep('error'); }
    }
  }, [token]);
  useEffect(() => { void check(); }, [check]);

  const validate = useCallback((v: Values): Errors => ({
    password: !passwordOk(v.password) ? passwordProblem(v.password) : undefined,
    confirm: v.confirm !== v.password ? PASSWORD_MESSAGES.mismatch : undefined,
  }), []);
  const val = useValidation(values, validate, { root: formRef });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!val.submit()) return;
    setBusy(true);
    try {
      await api<{ next: string }>(`/api/auth/invitation/${encodeURIComponent(token)}/accept`, {
        method: 'POST', body: { password: values.password }, redirectOn401: false,
      });
      setValues({ password: '', confirm: '' });
      // The session cookie is set: the invitation is done.
      setStep('redirecting');
      window.location.assign('/dashboard/overview');
    } catch (err) {
      if (isApiError(err) && err.status === 410) { setGoneMsg(err.message); setStep('expired'); }
      else if (!val.serverError(err)) setBanner(messageOf(err));
      setBusy(false);
    }
  };

  let body;
  switch (step) {
    case 'checking':
      body = <div className={x.center} aria-busy="true"><Spinner size="lg" label="Checking your invitation" /></div>;
      break;
    case 'redirecting':
      body = <div className={x.center} aria-busy="true"><Spinner size="lg" label="Opening your dashboard" /></div>;
      break;
    case 'error':
      body = <ErrorState title="We couldn’t check your invitation." onRetry={() => void check()}>{checkErr}</ErrorState>;
      break;
    case 'expired':
      body = (
        <>
          <AuthHead
            focusKey="expired"
            icon="alert"
            tone="warning"
            title="This invitation no longer works"
            sub={goneMsg || 'This invitation link has expired or was already used. Ask your Client admin to set a password for you.'}
          />
          <p className="muted">Invitation emails are no longer sent. Your Client admin creates your account with a password and shares it with you.</p>
          <div className={s.links}><Link href="/admin" className="label">Already set up? Sign in</Link></div>
        </>
      );
      break;
    case 'password':
      body = (
        <>
          <AuthHead
            title="Welcome to TRUTAG"
            sub={<>
              {inv?.name ? `${inv.name}, you’re` : 'You’re'} invited to <strong>{inv?.client_name}</strong>’s TRUTAG dashboard as <strong>{inv?.email}</strong>.
              {' '}Choose your password to start.
            </>}
          />
          {banner ? <Banner tone="danger">{banner}</Banner> : null}
          <form ref={formRef} className={s.form} onSubmit={onSubmit} noValidate>
            {/* Lets password managers save the right account. */}
            <input type="email" name="username" autoComplete="username" value={inv?.email ?? ''} readOnly hidden />
            <NewPasswordFields
              pwLabel="Password"
              confirmLabel="Confirm password"
              pw={values.password}
              confirm={values.confirm}
              onPw={(v) => setValues((o) => ({ ...o, password: v }))}
              onConfirm={(v) => setValues((o) => ({ ...o, confirm: v }))}
              pwError={val.errors.password}
              confirmError={val.errors.confirm}
            />
            <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Saving…">Set password and continue</Button>
          </form>
        </>
      );
      break;
  }
  return <AuthLayout>{body}</AuthLayout>;
}
