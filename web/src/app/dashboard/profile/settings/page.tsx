'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, downloadFile, isApiError, pickSaveFile, saveErrorMessage, stampedName, type ApiError } from '@/lib/api';
import { fmtDateTime, fmtNumber } from '@/lib/format';
import { MSG, isEmail, messageOf } from '@/lib/forms';
import {
  Banner, Button, Checkbox, ConfirmDialog, ErrorState, IconButton, InfoTip, Logo, SaveBar, Select, Skeleton, TextInput, Tip,
  useToast, useUnsavedChanges,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import type { Settings } from '../../_admin/types';
import a from '../../_admin/admin.module.css';

export default function SettingsPage() {
  return (
    <RequirePermission module="settings">
      <SettingsForm />
    </RequirePermission>
  );
}

interface Values {
  support_whatsapp: string;
  show_warranty_button: boolean;
  show_tap_count: boolean;
  alert_emails: string[];
  alert_each_not_genuine: boolean;
  daily_summary: boolean;
  require_2fa_all: boolean;
  session_hours: string;
}
const DEFAULT_THEME = '#66B846';
const MAX_EMAILS = 10;

function toValues(s: Settings): Values {
  return {
    support_whatsapp: s.support_whatsapp ?? '',
    show_warranty_button: s.show_warranty_button,
    show_tap_count: s.show_tap_count,
    alert_emails: s.alert_emails.length ? [...s.alert_emails] : [''],
    alert_each_not_genuine: s.alert_each_not_genuine,
    daily_summary: s.daily_summary,
    require_2fa_all: s.require_2fa_all,
    session_hours: String(s.session_hours || 8),
  };
}
const clean = (v: Values) => ({ ...v, alert_emails: v.alert_emails.map((e) => e.trim()).filter(Boolean) });
const equal = (x: Values, y: Values) => JSON.stringify(clean(x)) === JSON.stringify(clean(y));

function SettingsForm() {
  const { me, can, isAdmin } = useMe();
  const toast = useToast();
  const editable = can('settings', 'edit');
  const formRef = useRef<HTMLFormElement>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loadErr, setLoadErr] = useState<ApiError | null>(null);
  const [values, setValues] = useState<Values | null>(null);
  const [initial, setInitial] = useState<Values | null>(null);
  const [tried, setTried] = useState(false);
  const [serverErr, setServerErr] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoadErr(null);
    try {
      const s = await api<Settings>('/api/settings');
      setSettings(s); setValues(toValues(s)); setInitial(toValues(s));
    } catch (e) { setLoadErr(e as ApiError); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const dirty = !!values && !!initial && editable && !equal(values, initial);
  useUnsavedChanges(dirty && !saving);

  if (loadErr) {
    return (
      <div className={a.page}>
        <p className="muted">Settings for {me.client.name}. Changes apply to every product of this client.</p>
        <ErrorState title="We couldn’t load the settings." onRetry={() => void load()}>{loadErr.message}</ErrorState>
      </div>
    );
  }
  if (!settings || !values || !initial) {
    return (
      <div className={a.page} aria-busy="true">
        <p className="muted">Settings for {me.client.name}. Changes apply to every product of this client.</p>
        <Skeleton height={120} /><Skeleton height={180} /><Skeleton height={180} /><Skeleton height={140} />
      </div>
    );
  }

  const set = <K extends keyof Values>(k: K, v: Values[K]) => {
    setValues((x) => (x ? { ...x, [k]: v } : x));
    setServerErr((e) => { const n = { ...e }; delete n[k]; return n; });
  };
  const emailErrs = values.alert_emails.map((e) => (tried && e.trim() && !isEmail(e) ? MSG.validEmail : undefined));
  const firstEmailErr = emailErrs.findIndex(Boolean);

  const onSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true); setBanner(null);
    const bad = values.alert_emails.some((x) => x.trim() && !isEmail(x));
    if (bad) { requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    setSaving(true);
    try {
      const c = clean(values);
      const s = await api<Settings>('/api/settings', {
        method: 'PATCH',
        body: {
          support_whatsapp: c.support_whatsapp.trim() || null,
          show_warranty_button: c.show_warranty_button,
          show_tap_count: c.show_tap_count,
          alert_emails: c.alert_emails,
          alert_each_not_genuine: c.alert_each_not_genuine,
          daily_summary: c.daily_summary,
          require_2fa_all: c.require_2fa_all,
          session_hours: Number(c.session_hours),
        },
      });
      setSettings(s); setValues(toValues(s)); setInitial(toValues(s)); setTried(false);
      toast(`Settings saved for ${me.client.name}`);
    } catch (err) {
      if (isApiError(err) && err.field) {
        setServerErr({ [err.field]: err.message });
        requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      } else setBanner(messageOf(err));
    } finally { setSaving(false); }
  };

  const brand = settings.branding;
  const color = brand.theme_color || DEFAULT_THEME;
  const isDefault = !brand.theme_color && !brand.logo_url;

  return (
    <div className={a.page}>
      <p className="muted">Settings for {me.client.name}. Changes apply to every product of this client.</p>
      {banner ? <Banner tone="danger">{banner}</Banner> : null}
      {!editable ? <Banner tone="info">Your role can view these settings but not change them.</Banner> : null}
      <form ref={formRef} className={`${a.settings} ${a.settingsWide}`} onSubmit={onSubmit} noValidate>
        <section className={a.setRow} aria-labelledby="set-branding">
          <div>
            <h2 id="set-branding">Branding</h2>
            <p>Set by iinovon, so every client’s verify page stays trustworthy.</p>
          </div>
          <div className={a.setBody}>
            <div className={a.brandRow}>
              <span className={a.logoBox}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {brand.logo_url ? <img src={brand.logo_url} alt={`${me.client.name} logo`} /> : <Logo width={96} label="iinovon logo" />}
              </span>
              <span className={a.swatch} style={{ background: color }} aria-hidden="true" />
            </div>
            <div>
              <p><strong>{isDefault ? 'iinovon theme' : 'Your theme'}</strong> · {color.toUpperCase()}</p>
              <p className="muted">
                To change your logo or colour, contact iinovon at <a href={`mailto:${brand.support_email}`}>{brand.support_email}</a>.
              </p>
            </div>
          </div>
        </section>

        <section className={a.setRow} aria-labelledby="set-verify">
          <div>
            <h2 id="set-verify">Verify page</h2>
            <p>What customers see after a tap.</p>
          </div>
          <fieldset className={`${a.setBody} ${a.fieldset}`} disabled={!editable}>
            <legend className="visually-hidden">Verify page</legend>
            <Checkbox switch label={<Tip tip="Genuine results show a button where customers can register their product’s warranty.">Show Register warranty button</Tip>} data-tip="Genuine results show a button where customers can register their product’s warranty." checked={values.show_warranty_button} onCheckedChange={(v) => set('show_warranty_button', v)} />
            <Checkbox switch label={<Tip tip="Genuine results show how many times this tag has been tapped, which helps spot copied tags.">Show the number of taps so far</Tip>} data-tip="Genuine results show how many times this tag has been tapped, which helps spot copied tags." checked={values.show_tap_count} onCheckedChange={(v) => set('show_tap_count', v)} />
            <TextInput
              label="WhatsApp number for customers"
              tip="Customers can message your team on this number for help with a product."
              optional
              type="tel"
              placeholder="+92 3xx xxxxxxx"
              maxLength={40}
              hint="Shown on the Contact page and on Not genuine results."
              value={values.support_whatsapp}
              onValueChange={(v) => set('support_whatsapp', v)}
              error={serverErr.support_whatsapp}
            />
          </fieldset>
        </section>

        <section className={a.setRow} aria-labelledby="set-alerts">
          <div>
            <h2 id="set-alerts">Alerts</h2>
            <p>Who hears about fake or reused links.</p>
          </div>
          <fieldset className={`${a.setBody} ${a.fieldset}`} disabled={!editable}>
            <legend className="visually-hidden">Alerts</legend>
            <div className={a.emailList}>
              {values.alert_emails.map((em, i) => (
                <div className={a.emailRow} key={i}>
                  <TextInput
                    label={i === 0 ? 'Email alerts to' : `Email alerts to (${i + 1})`}
                    tip={i === 0 ? 'Who gets alert emails about suspicious taps. Up to 10 addresses.' : undefined}
                    hideLabel={i > 0}
                    type="email"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    maxLength={190}
                    value={em}
                    onValueChange={(v) => set('alert_emails', values.alert_emails.map((x, k) => (k === i ? v : x)))}
                    error={emailErrs[i] || (i === Math.max(0, firstEmailErr) && serverErr.alert_emails ? serverErr.alert_emails : undefined)}
                  />
                  {editable && values.alert_emails.length > 1 ? (
                    <IconButton icon="close" label={`Remove ${em || 'this email'}`} onClick={() => set('alert_emails', values.alert_emails.filter((_, k) => k !== i))} />
                  ) : null}
                </div>
              ))}
              {editable ? (
                <div>
                  <Button
                    variant="text"
                    icon="plus"
                    disabled={values.alert_emails.length >= MAX_EMAILS}
                    onClick={() => set('alert_emails', [...values.alert_emails, ''])}
                  >
                    {values.alert_emails.length >= MAX_EMAILS ? '10 emails is the most' : 'Add email'}
                  </Button>
                </div>
              ) : null}
            </div>
            <Checkbox switch label={<Tip tip="Sends an email to the addresses above each time a tap fails the check.">Email me for every Not genuine tap</Tip>} data-tip="Sends an email to the addresses above each time a tap fails the check." checked={values.alert_each_not_genuine} onCheckedChange={(v) => set('alert_each_not_genuine', v)} />
            <Checkbox switch label={<Tip tip="One email a day to the addresses above with yesterday’s genuine and not genuine tap counts.">Daily summary at 9:00 (Pakistan time)</Tip>} data-tip="One email a day to the addresses above with yesterday’s genuine and not genuine tap counts." checked={values.daily_summary} onCheckedChange={(v) => set('daily_summary', v)} />
          </fieldset>
        </section>

        <section className={a.setRow} aria-labelledby="set-signin">
          <div>
            <h2 id="set-signin">Sign-in</h2>
            <p>How long people stay signed in. Everyone signs in with email and password.</p>
          </div>
          <fieldset className={`${a.setBody} ${a.fieldset}`} disabled={!editable}>
            <legend className="visually-hidden">Sign-in</legend>
            <Select
              label="Sign out after"
              tip="How long people stay signed in before they must sign in again. Applies from their next sign-in."
              value={values.session_hours}
              onValueChange={(v) => set('session_hours', v)}
              options={[{ value: '1', label: '1 hour' }, { value: '8', label: '8 hours' }, { value: '24', label: '24 hours' }]}
              error={serverErr.session_hours}
            />
          </fieldset>
        </section>

        {editable ? (
          <div className={a.stickyBar}>
            <SaveBar
              dirty={dirty}
              saving={saving}
              submit
              onDiscard={() => { setValues(initial); setTried(false); setServerErr({}); toast('Changes discarded'); }}
              note="You have unsaved changes"
            />
          </div>
        ) : null}
      </form>
      {isAdmin && me.client.backup_allowed ? <DataBackup code={me.client.code} /> : null}
    </div>
  );
}

interface BackupHistory { allowed: boolean; items: Array<{ id: number; created_at: string; row_count: number | null; by_name: string | null; by_iinovon: boolean }> }

/** Shown only when iinovon allows data backup for this client. Downloads a ZIP of this client's data as CSV files. */
function DataBackup({ code }: { code: string }) {
  const toast = useToast();
  const [data, setData] = useState<BackupHistory | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const load = useCallback(() => {
    setLoadErr(null);
    api<BackupHistory>('/api/backup').then(setData).catch((e) => setLoadErr(messageOf(e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  // Asks where to save first (Chrome, Edge); other browsers save to their downloads folder.
  const download = async () => {
    if (busy) return;
    const slug = code.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
    const name = stampedName(`trutag-${slug}-data`, '.zip');
    const target = await pickSaveFile(name, { description: 'ZIP file', accept: { 'application/zip': ['.zip'] } }); // first, while the click still counts
    if (target === 'cancelled') return;
    setBusy(true);
    try {
      if (target === 'unsupported') {
        await downloadFile('/api/backup/export', { method: 'POST', body: {} }, name);
        toast('Backup downloaded. Your browser saved it to its downloads folder.');
      } else {
        await downloadFile('/api/backup/export', { method: 'POST', body: {} }, name, target);
        toast(`Backup saved to ${target.name}`);
      }
      load();
    } catch (e) { toast(saveErrorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <section className={`card ${a.setRow} ${a.setCard} ${a.settingsWide}`} aria-labelledby="set-backup" style={{ marginTop: 'var(--space-6)' }}>
      <div>
        <h2 id="set-backup">Data backup <InfoTip label="Data backup" tip="Available because iinovon turned it on for your account. Each download is logged." /></h2>
        <p>A ZIP of CSV files with all of this dashboard’s data: products, batches, tags, scans, alerts, users and the audit trail. Passwords and keys are never included.</p>
      </div>
      <div className={a.setBody}>
        <div className="row">
          <Button variant="primary" icon="download" onClick={() => void download()} loading={busy} loadingText="Preparing…" data-tip="Asks where to save, then saves a ZIP of CSV files with all your data. Keep it somewhere safe.">Download backup</Button>
        </div>
        <div>
          <p className="label">Previous downloads</p>
          {loadErr ? (
            <p className="caption">We couldn’t load the download history. {loadErr} <button type="button" className="link-button" onClick={load}>Try again</button></p>
          ) : !data ? <Skeleton height={40} /> : data.items.length ? (
            <ul className="stack-sm" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {data.items.map((r) => (
                <li key={r.id} className="caption">
                  {fmtDateTime(r.created_at)} · {r.by_name || 'Unknown'}{r.by_iinovon ? ' (iinovon)' : ''} · {fmtNumber(r.row_count ?? 0)} rows
                </li>
              ))}
            </ul>
          ) : <p className="caption muted">No downloads yet.</p>}
        </div>
      </div>
    </section>
  );
}
