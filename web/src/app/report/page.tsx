'use client';

// X_Report: what's wrong, where found (required), optional mobile → POST /public/api/report → /report-sent.
import { use, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { PublicShell } from '@/ui/shells/PublicShell';
import { Banner, Button, Icon, TextInput } from '@/ui';
import { api, isApiError } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { backToResult } from '../(public)/_components/token';
import { BackLink, TrustFooter, styles as s } from '../(public)/_components/parts';
import { TIMED_OUT, isMobile, useFromResult } from '../(public)/_components/useFromResult';

const REASONS = [
  { value: 'not_genuine', label: 'The tag says Not genuine' },
  { value: 'fake_or_damaged', label: 'The product looks fake or damaged' },
  { value: 'tag_missing', label: 'The tag is missing or peeled' },
  { value: 'other', label: 'Something else' },
] as const;

interface Values { reason: string; where_found: string; mobile: string }

function validate(v: Values): Errors {
  return {
    reason: v.reason ? undefined : 'Choose what is wrong',
    where_found: v.where_found.trim() ? undefined : 'Tell us where you found it',
    mobile: !v.mobile.trim() || isMobile(v.mobile) ? undefined : 'Enter your mobile number',
  };
}

export default function ReportPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const { from } = use(searchParams);
  const { token, ready, payload } = useFromResult(from);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({ reason: '', where_found: '', mobile: '' });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const v = useValidation(values, validate, { root: formRef });
  const set = useCallback(<K extends keyof Values>(k: K, val: Values[K]) => setValues((x) => ({ ...x, [k]: val })), []);

  // Coming from a Not genuine result, the first reason is already picked (prototype behaviour).
  useEffect(() => {
    if (ready && payload?.result === 'not_genuine') setValues((x) => (x.reason ? x : { ...x, reason: 'not_genuine' }));
  }, [ready, payload]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !ready) return;
    setBanner(null);
    if (!v.submit()) return;
    setBusy(true);
    try {
      await api('/public/api/report', {
        method: 'POST',
        body: {
          form_token: payload?.form_token || undefined,
          reason: values.reason,
          where_found: values.where_found.trim(),
          mobile: values.mobile.trim() || undefined,
        },
      });
      router.replace('/report-sent');
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.status === 410) { setExpired(true); return; }
      if (!v.serverError(err)) setBanner(messageOf(err));
    }
  }

  const reasonErrId = v.errors.reason ? 'reason-err' : undefined;

  return (
    <PublicShell hideTrust>
      <div className={s.page}>
        <div className={s.body} style={{ paddingTop: 'var(--space-1)' }}>
          {token ? <BackLink href={backToResult(token)} /> : null}
          <h1 className={s.title}>Report a problem</h1>
          {expired ? (
            <Banner tone="warning" role="alert">{TIMED_OUT}</Banner>
          ) : (
            <>
              {banner ? <Banner tone="danger" role="alert">{banner}</Banner> : null}
              <form ref={formRef} id="report-form" className={s.form} onSubmit={onSubmit} noValidate>
                <div className={s.form} style={{ gap: 'var(--space-2)' }}>
                  <fieldset className={s.radioList} aria-describedby={reasonErrId}>
                    <legend>What’s wrong?</legend>
                    {REASONS.map((r) => (
                      <label key={r.value} className={s.radioRow}>
                        <input type="radio" name="reason" value={r.value} checked={values.reason === r.value}
                          aria-invalid={v.errors.reason ? true : undefined}
                          onChange={() => set('reason', r.value)} />
                        <span>{r.label}</span>
                      </label>
                    ))}
                  </fieldset>
                  {v.errors.reason ? (
                    <p id="reason-err" className={s.fieldError}><Icon name="alert" size={14} strokeWidth={2} /><span>{v.errors.reason}</span></p>
                  ) : null}
                </div>
                <TextInput label="Where did you find it?" size="lg" placeholder="Shop, market or website" maxLength={255}
                  value={values.where_found} onValueChange={(x) => set('where_found', x)} error={v.errors.where_found} required />
                <TextInput label="Mobile number" optional size="lg" type="tel" inputMode="tel" autoComplete="tel"
                  placeholder="So the brand can call you back" maxLength={14}
                  hint="03xx xxxxxxx. We only use it about this report."
                  value={values.mobile} onValueChange={(x) => set('mobile', x)} error={v.errors.mobile} />
              </form>
            </>
          )}
        </div>
        {!expired ? (
          <div className={s.formActions}>
            <Button type="submit" form="report-form" variant="primary" size="lg" block className={s.submit}
              loading={busy} loadingText="Sending…" disabled={!ready}>
              Send report
            </Button>
          </div>
        ) : null}
      </div>
      <TrustFooter from={token} showHelp={false} />
    </PublicShell>
  );
}
