'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '@/lib/api';
import { isEmail, messageOf } from '@/lib/forms';
import { PASSWORD_MESSAGES, passwordOk, passwordProblem } from '@/lib/password';
import {
  Banner, Button, ButtonLink, ColorInput, LogoUpload, PageHeader, PasswordInput, Select, TextInput, WizardSteps, useToast,
} from '@/ui';
import { BrandPreview, Swatch } from '../../_components/brand';
import { clientCodeError } from '../../_components/ClientDialogs';
import { LeaveGuard } from '../../_components/LeaveGuard';
import { useIndustryOptions } from '../../_components/useIndustries';
import { CONSOLE_API, DEFAULT_THEME, type ClientRow } from '../../_components/types';
import s from '../../_components/console.module.css';

interface Values {
  name: string; code: string; website: string; industry: string;
  color: string; logo: string | null;
  adminName: string; adminEmail: string; adminPassword: string; adminConfirm: string;
}
type Errs = Partial<Record<keyof Values, string>>;

const STEPS = [
  { id: 'brand', label: 'Brand' },
  { id: 'theme', label: 'Theme', optional: true },
  { id: 'admin', label: 'Client admin' },
  { id: 'review', label: 'Review' },
];
const FIELD_STEP: Record<string, number> = { name: 0, code: 0, website: 0, industry_id: 0, theme_color: 1, logo_data_url: 1, 'admin.name': 2, 'admin.email': 2, 'admin.password': 2 };
const FIELD_KEY: Record<string, keyof Values> = {
  name: 'name', code: 'code', website: 'website', industry_id: 'industry', theme_color: 'color', logo_data_url: 'logo', 'admin.name': 'adminName', 'admin.email': 'adminEmail', 'admin.password': 'adminPassword',
};
const ID: Partial<Record<keyof Values, string>> = { name: 'nc-name', code: 'nc-code', website: 'nc-site', industry: 'nc-industry', adminName: 'nc-aname', adminEmail: 'nc-aemail', adminPassword: 'nc-apw', adminConfirm: 'nc-apw2' };

function validateStep(step: number, v: Values): Errs {
  if (step === 0) {
    return { name: !v.name.trim() ? 'Enter the brand name' : undefined, code: clientCodeError(v.code) };
  }
  if (step === 2) {
    return {
      adminName: !v.adminName.trim() ? 'Enter their full name' : undefined,
      adminEmail: !v.adminEmail.trim() ? 'Enter their email' : !isEmail(v.adminEmail) ? 'Enter a valid email address' : undefined,
      adminPassword: !passwordOk(v.adminPassword) ? passwordProblem(v.adminPassword) : undefined,
      adminConfirm: v.adminConfirm !== v.adminPassword ? PASSWORD_MESSAGES.mismatch : undefined,
    };
  }
  return {};
}
const clean = (e: Errs) => Object.fromEntries(Object.entries(e).filter(([, m]) => m)) as Errs;

export default function NewClientPage() {
  const router = useRouter();
  const toast = useToast();
  const [v, setV] = useState<Values>({ name: '', code: '', website: '', industry: '', color: DEFAULT_THEME, logo: null, adminName: '', adminEmail: '', adminPassword: '', adminConfirm: '' });
  const industries = useIndustryOptions();
  const [step, setStep] = useState(0);
  const [maxStep, setMaxStep] = useState(0);
  const [submitted, setSubmitted] = useState<Record<number, boolean>>({});
  const [server, setServer] = useState<Errs>({});
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  const errors: Errs = { ...server, ...(submitted[step] ? clean(validateStep(step, v)) : {}) };
  const set = <K extends keyof Values>(k: K, val: Values[K]) => {
    setV((o) => ({ ...o, [k]: val }));
    setServer((x) => { if (!x[k]) return x; const n = { ...x }; delete n[k]; return n; });
  };

  // Move focus to the step heading when the step changes (not on first load).
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    panelRef.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [step]);

  const focusFirstError = (e: Errs) => {
    const k = (Object.keys(ID) as Array<keyof Values>).find((key) => e[key]);
    if (k && ID[k]) requestAnimationFrame(() => document.getElementById(ID[k]!)?.focus());
  };

  const go = (n: number) => { setStep(n); setMaxStep((m) => Math.max(m, n)); setBanner(null); };

  const next = (e?: FormEvent) => {
    e?.preventDefault();
    setSubmitted((x) => ({ ...x, [step]: true }));
    const errs = clean(validateStep(step, v));
    if (Object.keys(errs).length) { focusFirstError(errs); return; }
    go(step + 1);
  };

  const skipTheme = () => { setV((o) => ({ ...o, color: DEFAULT_THEME, logo: null })); go(2); };

  const create = async () => {
    // Re-check every step before sending (steps can be reopened and edited).
    for (const st of [0, 2]) {
      const errs = clean(validateStep(st, v));
      if (Object.keys(errs).length) { setSubmitted((x) => ({ ...x, [st]: true })); setStep(st); focusFirstError(errs); return; }
    }
    setBusy(true); setBanner(null);
    try {
      const res = await api<{ item: ClientRow }>(`${CONSOLE_API}/clients`, {
        method: 'POST',
        body: {
          name: v.name.trim(),
          code: v.code.trim().toUpperCase(),
          website: v.website.trim() || undefined,
          industry_id: v.industry ? Number(v.industry) : undefined,
          theme_color: v.color.toUpperCase(),
          logo_data_url: v.logo || undefined,
          admin: { name: v.adminName.trim(), email: v.adminEmail.trim(), password: v.adminPassword },
        },
      });
      toast(`${res.item.name} onboarded. ${v.adminName.trim()} can sign in now with ${v.adminEmail.trim()}`);
      router.push(`/console/clients/${res.item.id}`);
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.field && FIELD_KEY[err.field]) {
        const key = FIELD_KEY[err.field];
        setServer({ [key]: err.message });
        const st = FIELD_STEP[err.field];
        setStep(st);
        if (ID[key]) requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(ID[key]!)?.focus()));
        return;
      }
      setBanner(messageOf(err));
    }
  };

  const isDefaultTheme = v.color.toUpperCase() === DEFAULT_THEME && !v.logo;
  const started = !busy && (!!(v.name.trim() || v.code.trim() || v.website.trim() || v.industry || v.adminName.trim() || v.adminEmail.trim() || v.adminPassword) || !isDefaultTheme);
  const done = Array.from({ length: maxStep + 1 }, (_, i) => i).filter((i) => i !== step && i <= maxStep);
  const footNote = <p className="caption muted">Nothing is created until the last step.</p>;

  return (
    <div className={s.page}>
      <LeaveGuard dirty={started} title="Leave without creating the client?">
        What you entered for this new client is lost. Nothing has been created yet.
      </LeaveGuard>
      <PageHeader
        back={{ href: '/console/clients', label: 'Clients' }}
        title="New client"
        description="Everything a new brand needs for its first production run."
      />
      <div className={s.wizard}>
        <WizardSteps steps={STEPS} current={step} done={done} onStepClick={(i) => { if (i <= maxStep) go(i); }} label="Onboarding steps" />

        <div ref={panelRef} className="card">
          {step === 0 ? (
            <form className={s.wizardPanel} onSubmit={next} noValidate aria-labelledby="st-brand">
              <p className="overline muted">Step 1 of 4</p>
              <h2 id="st-brand" tabIndex={-1}>Brand</h2>
              <p className="muted">The brand as customers know it.</p>
              <TextInput id={ID.name} label="Brand name" value={v.name} maxLength={120} autoComplete="off" required error={errors.name}
                onValueChange={(x) => set('name', x)} />
              <TextInput id={ID.code} label="Client code" tip="Short letters that start every tag serial for this brand. Pick carefully; it locks once tags exist." value={v.code} maxLength={4} autoComplete="off" required error={errors.code}
                hint="2–4 letters. Starts every serial, like IIN-000001. Can’t change once tags exist."
                onValueChange={(x) => set('code', x.toUpperCase().replace(/[^A-Z]/g, ''))} />
              <TextInput id={ID.website} label="Website" optional value={v.website} placeholder="https://" inputMode="url" autoComplete="off"
                error={errors.website} onValueChange={(x) => set('website', x)} />
              <Select id={ID.industry} label="Industry" optional tip="Used to group and filter clients in the console." value={v.industry} placeholder="Choose an industry" error={errors.industry}
                hint="Missing one? Add it on the Industries page." options={industries.options} onValueChange={(x) => set('industry', x)} />
              <div className="form-actions">
                <ButtonLink href="/console/clients">Cancel</ButtonLink>
                <Button variant="primary" type="submit" iconEnd="arrow-right">Next: theme</Button>
              </div>
              {footNote}
            </form>
          ) : null}

          {step === 1 ? (
            <form className={s.wizardPanel} onSubmit={next} noValidate aria-labelledby="st-theme">
              <p className="overline muted">Step 2 of 4</p>
              <h2 id="st-theme" tabIndex={-1}>Theme</h2>
              <p className="muted">What customers see after a tap. Skip it to use the iinovon theme; you can change it later.</p>
              <div className={s.themeGrid}>
                <div className={s.controls}>
                  <LogoUpload value={v.logo} onValueChange={(x) => set('logo', x)} error={errors.logo}
                    hint="PNG, SVG or JPG with a transparent background, up to 512 KB." />
                  <ColorInput label="Brand colour" value={v.color} onValueChange={(x) => set('color', x)} error={errors.color}
                    hint="Used for the result header and buttons on this client’s customer pages." />
                </div>
                <BrandPreview color={v.color} logo={v.logo} brandName={v.name} />
              </div>
              <div className="form-actions">
                <Button onClick={() => go(0)} icon="arrow-left">Back</Button>
                <Button variant="primary" type="submit" iconEnd="arrow-right">Next: client admin</Button>
                <Button variant="text" onClick={skipTheme} data-tip="Uses the standard iinovon colour and no logo. You can set a theme later.">Skip, use iinovon theme</Button>
              </div>
              {footNote}
            </form>
          ) : null}

          {step === 2 ? (
            <form className={s.wizardPanel} onSubmit={next} noValidate aria-labelledby="st-admin">
              <p className="overline muted">Step 3 of 4</p>
              <h2 id="st-admin" tabIndex={-1}>Client admin</h2>
              <p className="muted">The person at the brand who runs their dashboard. Set their sign-in password here and share it with them. They can sign in at once and change it from My profile.</p>
              <TextInput id={ID.adminName} label="Full name" value={v.adminName} maxLength={120} autoComplete="off" required error={errors.adminName}
                onValueChange={(x) => set('adminName', x)} />
              <TextInput id={ID.adminEmail} label="Email" tip="They sign in to the client dashboard with this email." type="email" value={v.adminEmail} maxLength={190} autoComplete="off" required error={errors.adminEmail}
                onValueChange={(x) => set('adminEmail', x)} />
              <PasswordInput id={ID.adminPassword} label="Password" showRules autoComplete="new-password" required value={v.adminPassword} error={errors.adminPassword}
                tip="No email is sent. Share this password with them yourself." onValueChange={(x) => set('adminPassword', x)} />
              <PasswordInput id={ID.adminConfirm} label="Confirm password" autoComplete="new-password" required value={v.adminConfirm} error={errors.adminConfirm}
                onValueChange={(x) => set('adminConfirm', x)} />
              <div className="form-actions">
                <Button onClick={() => go(1)} icon="arrow-left">Back</Button>
                <Button variant="primary" type="submit" iconEnd="arrow-right">Next: review</Button>
              </div>
              {footNote}
            </form>
          ) : null}

          {step === 3 ? (
            <div className={s.wizardPanel} aria-labelledby="st-review" role="group">
              <p className="overline muted">Step 4 of 4</p>
              <h2 id="st-review" tabIndex={-1}>Review</h2>
              <p className="muted">Check everything. The client admin can sign in as soon as you create the client.</p>
              {banner ? <Banner tone="danger">{banner}</Banner> : null}
              <dl className={s.reviewList}>
                <div>
                  <dt>Brand</dt>
                  <dd>{v.name.trim()} · <span className="mono">{v.code.trim().toUpperCase()}</span></dd>
                  <Button variant="text" onClick={() => go(0)} aria-label="Change brand">Change</Button>
                </div>
                <div>
                  <dt>Website</dt>
                  <dd>{v.website.trim() || '—'}</dd>
                  <Button variant="text" onClick={() => go(0)} aria-label="Change website">Change</Button>
                </div>
                <div>
                  <dt>Industry</dt>
                  <dd>{industries.options.find((o) => o.value === v.industry)?.label || '—'}</dd>
                  <Button variant="text" onClick={() => go(0)} aria-label="Change industry">Change</Button>
                </div>
                <div>
                  <dt>Theme</dt>
                  <dd>
                    <Swatch color={v.color} />
                    {isDefaultTheme ? 'iinovon theme' : `${v.color.toUpperCase()}${v.logo ? ' · own logo' : ''}`}
                  </dd>
                  <Button variant="text" onClick={() => go(1)} aria-label="Change theme">Change</Button>
                </div>
                <div>
                  <dt>Client admin</dt>
                  <dd className={s.wrap}>{v.adminName.trim()} · {v.adminEmail.trim()} · password set</dd>
                  <Button variant="text" onClick={() => go(2)} aria-label="Change client admin">Change</Button>
                </div>
              </dl>
              <div className="form-actions">
                <Button onClick={() => go(2)} icon="arrow-left" disabled={busy}>Back</Button>
                <Button variant="primary" onClick={create} data-tip="Creates the client and its Client admin account, ready to sign in." loading={busy} loadingText="Creating…">Create client</Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
