'use client';
import Link from 'next/link';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import { Banner, Button, Card, PasswordInput, useToast } from '@/ui';

interface Values { current_password: string; new_password: string; confirm: string }
const EMPTY: Values = { current_password: '', new_password: '', confirm: '' };

/** Change password card. The server signs out every other device and emails a "password changed" note. */
export function PasswordCard({ onChanged }: { onChanged?: () => void }) {
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const validate = useCallback((v: Values): Errors => ({
    current_password: !v.current_password ? PASSWORD_MESSAGES.enter : undefined,
    new_password: !passwordOk(v.new_password) ? passwordProblem(v.new_password)
      : v.new_password === v.current_password ? PASSWORD_MESSAGES.reused : undefined,
    confirm: v.confirm !== v.new_password ? PASSWORD_MESSAGES.mismatch : undefined,
  }), []);
  const val = useValidation(values, validate, { root: formRef });
  const set = (k: keyof Values) => (x: string) => setValues((v) => ({ ...v, [k]: x }));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null); setDone(false);
    if (!val.submit()) return;
    setSaving(true);
    try {
      await api('/api/me/password', { method: 'POST', body: { current_password: values.current_password, new_password: values.new_password } });
      setValues(EMPTY);
      val.reset();
      setDone(true);
      toast('Password changed');
      onChanged?.();
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally { setSaving(false); }
  };

  return (
    <Card title="Change password">
      <form ref={formRef} className="form" onSubmit={onSubmit} noValidate>
        {done ? (
          <Banner tone="success" title="Password changed.">You’re signed out on your other devices. We emailed you to confirm.</Banner>
        ) : null}
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <PasswordInput
          label="Current password"
          autoComplete="current-password"
          value={values.current_password}
          onValueChange={set('current_password')}
          error={val.errors.current_password}
          labelAction={<Link href="/forgot" className="label">Forgot your current password?</Link>}
        />
        <PasswordInput label="New password" tip="12+ characters with upper and lower case, a number and a symbol. Can’t be one you used recently." showRules value={values.new_password} onValueChange={set('new_password')} error={val.errors.new_password} />
        <PasswordInput label="Confirm new password" autoComplete="new-password" value={values.confirm} onValueChange={set('confirm')} error={val.errors.confirm} />
        <p className="muted">Changing it signs you out on every other device.</p>
        <div className="form-actions">
          <Button type="submit" variant="primary" loading={saving} loadingText="Saving…">Change password</Button>
        </div>
      </form>
    </Card>
  );
}
