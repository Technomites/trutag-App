'use client';
/** X_Reset → X_ResetDone, or X_ResetExpired (+ phone X_M_*). Link works once, for 30 minutes. */
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import { Banner, Button, ButtonLink, ErrorState, Spinner } from '@/ui';
import { AuthLayout } from '@/ui/auth/AuthFlow';
import { AuthHead, NewPasswordFields, authStyles as s } from './AuthBits';
import x from './auth-extra.module.css';

type Step = 'checking' | 'form' | 'done' | 'expired' | 'error';
interface Values { new_password: string; confirm: string }

export function ResetFlow({ token }: { token: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<Step>('checking');
  const [checkErr, setCheckErr] = useState<string | null>(null);
  const [values, setValues] = useState<Values>({ new_password: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const check = useCallback(async () => {
    setStep('checking'); setCheckErr(null);
    try {
      await api(`/api/auth/reset/${encodeURIComponent(token)}`, { redirectOn401: false });
      setStep('form');
    } catch (e) {
      if (isApiError(e) && (e.status === 410 || e.status === 404 || e.code === 'gone')) setStep('expired');
      else { setCheckErr(messageOf(e)); setStep('error'); }
    }
  }, [token]);
  useEffect(() => { void check(); }, [check]);

  const validate = useCallback((v: Values): Errors => ({
    new_password: !passwordOk(v.new_password) ? passwordProblem(v.new_password) : undefined,
    confirm: v.confirm !== v.new_password ? PASSWORD_MESSAGES.mismatch : undefined,
  }), []);
  const val = useValidation(values, validate, { root: formRef });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!val.submit()) return;
    setBusy(true);
    try {
      await api('/api/auth/reset', { method: 'POST', body: { token, new_password: values.new_password }, redirectOn401: false });
      setValues({ new_password: '', confirm: '' });
      setStep('done');
    } catch (err) {
      if (isApiError(err) && err.status === 410) setStep('expired');
      else if (!val.serverError(err)) setBanner(messageOf(err));
    } finally { setBusy(false); }
  };

  let body;
  switch (step) {
    case 'checking':
      body = <div className={x.center} aria-busy="true"><Spinner size="lg" label="Checking your link" /></div>;
      break;
    case 'error':
      body = (
        <ErrorState title="We couldn’t check your link." onRetry={() => void check()}>{checkErr}</ErrorState>
      );
      break;
    case 'expired':
      body = (
        <>
          <AuthHead focusKey="expired" icon="alert" tone="warning" title="This link no longer works" sub="Reset links work for 30 minutes and only once. This one has expired or was already used." />
          <div className={s.form}>
            <ButtonLink href="/forgot" variant="primary" size="lg" block>Send a new link</ButtonLink>
          </div>
          <div className={s.links}><Link href="/admin" className="label">← Back to sign in</Link></div>
        </>
      );
      break;
    case 'done':
      body = (
        <>
          <AuthHead focusKey="done" icon="check" tone="green" title="Password changed" sub="You’re signed out on every other device. We’ve emailed you to confirm the change." />
          <div className={s.form}>
            <ButtonLink href="/admin" variant="primary" size="lg" block>Sign in</ButtonLink>
          </div>
        </>
      );
      break;
    case 'form':
      body = (
        <>
          <AuthHead title="Set a new password" sub="Changing it signs you out on every other device." />
          {banner ? <Banner tone="danger">{banner}</Banner> : null}
          <form ref={formRef} className={s.form} onSubmit={onSubmit} noValidate>
            <NewPasswordFields
              pw={values.new_password}
              confirm={values.confirm}
              onPw={(v) => setValues((o) => ({ ...o, new_password: v }))}
              onConfirm={(v) => setValues((o) => ({ ...o, confirm: v }))}
              pwHint="Can’t be one you’ve used recently on this account."
              pwError={val.errors.new_password}
              confirmError={val.errors.confirm}
            />
            <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Saving…">Set new password</Button>
          </form>
        </>
      );
      break;
  }
  return <AuthLayout>{body}</AuthLayout>;
}
