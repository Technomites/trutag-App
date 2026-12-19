'use client';
/** X_Forgot → X_ForgotSent (+ phone X_M_Forgot / X_M_ForgotSent). Never says whether the email has an account. */
import Link from 'next/link';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '@/lib/api';
import { MSG, isEmail, messageOf, useValidation, type Errors } from '@/lib/forms';
import { Banner, Button, TextInput, useToast } from '@/ui';
import { AuthLayout } from '@/ui/auth/AuthFlow';
import { AuthHead, authStyles as s } from './AuthBits';

interface Values { email: string }

export function ForgotFlow() {
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({ email: '' });
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const validate = useCallback((v: Values): Errors => ({
    email: !v.email.trim() ? MSG.enterEmail : !isEmail(v.email) ? MSG.validEmail : undefined,
  }), []);
  const val = useValidation(values, validate, { root: formRef });

  const send = async (email: string) => {
    await api('/api/auth/forgot', { method: 'POST', body: { email }, redirectOn401: false });
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!val.submit()) return;
    setBusy(true);
    try {
      const email = values.email.trim();
      await send(email);
      setSentTo(email);
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally { setBusy(false); }
  };

  const again = async () => {
    if (!sentTo) return;
    setBusy(true); setBanner(null);
    try { await send(sentTo); toast('We sent a new link. Only the newest link works'); }
    catch (err) { setBanner(isApiError(err) ? err.message : messageOf(err)); }
    finally { setBusy(false); }
  };

  if (sentTo) {
    return (
      <AuthLayout>
        <AuthHead
          focusKey="sent"
          icon="mail"
          title="Check your email"
          sub={<>If an account exists for <strong>{sentTo}</strong>, we’ve sent a link to reset the password. It works for 30 minutes, once.</>}
        />
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <div className="stack-sm">
          <p className="muted">Not there after a few minutes? Check your spam folder.</p>
          <p className="muted">Only the newest link works.</p>
        </div>
        <div className={s.links}>
          <Button onClick={() => void again()} loading={busy} loadingText="Sending…">Send the link again</Button>
          <Link href="/admin" className="label">← Back to sign in</Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthHead title="Reset your password" sub="Enter the email you sign in with. We’ll send a link to set a new password." />
      {banner ? <Banner tone="danger">{banner}</Banner> : null}
      <form ref={formRef} className={s.form} onSubmit={onSubmit} noValidate>
        <TextInput
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="off"
          spellCheck={false}
          size="lg"
          value={values.email}
          onValueChange={(v) => setValues({ email: v })}
          error={val.errors.email}
        />
        <Button type="submit" variant="primary" size="lg" block loading={busy} loadingText="Sending…">Send reset link</Button>
      </form>
      <div className={s.links}>
        <Link href="/admin" className="label">← Back to sign in</Link>
      </div>
    </AuthLayout>
  );
}
