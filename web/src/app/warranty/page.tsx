'use client';

// X_Warranty: name, mobile (03xx xxxxxxx), optional city / date bought / shop, consent → POST /public/api/warranty → /sent.
import { use, useCallback, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { PublicShell } from '@/ui/shells/PublicShell';
import { Banner, Button, Checkbox, DateInput, Skeleton, TextInput } from '@/ui';
import { api, isApiError } from '@/lib/api';
import { isoDay } from '@/lib/format';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { storeWarrantySent } from '../(public)/_components/result-store';
import { backToResult } from '../(public)/_components/token';
import { BackLink, TrustFooter, brandStyle, cx, styles as s } from '../(public)/_components/parts';
import { TIMED_OUT, isMobile, useFromResult } from '../(public)/_components/useFromResult';

interface Values { name: string; mobile: string; city: string; bought_on: string; shop: string; consent: boolean }

function validate(v: Values): Errors {
  return {
    name: v.name.trim() ? undefined : 'Enter your name',
    mobile: isMobile(v.mobile) ? undefined : 'Enter your mobile number',
    consent: v.consent ? undefined : 'Tick the box to agree',
  };
}

export default function WarrantyPage({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const { from } = use(searchParams);
  const { token, ready, payload } = useFromResult(from);
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({ name: '', mobile: '', city: '', bought_on: '', shop: '', consent: false });
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const v = useValidation(values, validate, { root: formRef });
  const set = useCallback(<K extends keyof Values>(k: K, val: Values[K]) => setValues((x) => ({ ...x, [k]: val })), []);
  const today = useMemo(() => isoDay(), []);

  const usable = !!(payload && payload.result === 'genuine' && payload.form_token && token);
  const brand = brandStyle(payload?.client?.theme_color);
  const clientName = payload?.client?.name || 'the brand';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || !usable) return;
    setBanner(null);
    if (!v.submit()) return;
    setBusy(true);
    try {
      await api('/public/api/warranty', {
        method: 'POST',
        body: {
          form_token: payload!.form_token,
          name: values.name.trim(),
          mobile: values.mobile.trim(),
          city: values.city.trim() || undefined,
          bought_on: values.bought_on || undefined,
          shop: values.shop.trim() || undefined,
          consent: true,
        },
      });
      storeWarrantySent(token!, { mobile: values.mobile.trim() });
      router.replace(`/sent?from=${encodeURIComponent(token!)}`);
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.status === 410) { setExpired(true); return; }
      if (!v.serverError(err)) setBanner(messageOf(err));
    }
  }

  return (
    <PublicShell hideTrust>
      <div className={s.page} style={brand}>
        <div className={s.body} style={{ paddingTop: 'var(--space-1)' }}>
          {token ? <BackLink href={backToResult(token)} /> : null}
          <h1 className={s.title}>Register warranty</h1>
          {!ready ? (
            <div aria-busy="true"><Skeleton height={64} /></div>
          ) : !usable || expired ? (
            <Banner tone="warning" role="alert">{TIMED_OUT}</Banner>
          ) : (
            <>
              <div className={s.summary}>
                <span style={{ minWidth: 0 }}>
                  <span className={cx(s.small, s.muted)} style={{ display: 'block' }}>{clientName}</span>
                  <span className={s.wrap} style={{ fontWeight: 500 }}>{payload!.product?.name}</span>
                </span>
                <span className={s.summaryRight}>
                  {payload!.tag?.serial}<br />Genuine
                </span>
              </div>
              {banner ? <Banner tone="danger" role="alert">{banner}</Banner> : null}
              <form ref={formRef} id="warranty-form" className={s.form} onSubmit={onSubmit} noValidate>
                <TextInput label="Your name" size="lg" autoComplete="name" placeholder="As on your ID" maxLength={120}
                  value={values.name} onValueChange={(x) => set('name', x)} error={v.errors.name} required />
                <TextInput label="Mobile number" size="lg" type="tel" inputMode="tel" autoComplete="tel" placeholder="03xx xxxxxxx" maxLength={14}
                  value={values.mobile} onValueChange={(x) => set('mobile', x)} error={v.errors.mobile}
                  hint="We only use it about this warranty." required />
                <div className={s.two}>
                  <TextInput label="City" optional size="lg" autoComplete="address-level2" placeholder="Lahore" maxLength={80}
                    value={values.city} onValueChange={(x) => set('city', x)} />
                  <DateInput label="Bought on" optional size="lg" max={today}
                    value={values.bought_on} onValueChange={(x) => set('bought_on', x)} error={v.errors.bought_on} />
                </div>
                <TextInput label="Where did you buy it?" optional size="lg" placeholder="Shop name or website" maxLength={120}
                  value={values.shop} onValueChange={(x) => set('shop', x)} />
                <Checkbox
                  checked={values.consent}
                  onCheckedChange={(x) => set('consent', x)}
                  error={v.errors.consent}
                  label={`I agree that ${clientName} can use my name and mobile number for this warranty only.`}
                  description="Your number is not shared or used for marketing. You can ask the brand to delete it at any time."
                />
              </form>
            </>
          )}
        </div>
        {ready && usable && !expired ? (
          <div className={s.formActions}>
            <Button type="submit" form="warranty-form" variant="primary" size="lg" block className={s.submit}
              loading={busy} loadingText="Registering…">
              Register warranty
            </Button>
          </div>
        ) : null}
      </div>
      <TrustFooter from={token} showHelp={false} />
    </PublicShell>
  );
}
