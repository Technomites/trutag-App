'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '@/lib/api';
import { isEmail, messageOf, useValidation } from '@/lib/forms';
import { fmtDateTime } from '@/lib/format';
import {
  Banner, Button, Checkbox, ErrorState, PageHeader, PasswordInput, Select, Skeleton, TextInput, useToast,
} from '@/ui';
import { useConsoleMe } from '@/ui/shells/ConsoleShell';
import { LeaveGuard } from '../_components/LeaveGuard';
import { useResource } from '../_components/useResource';
import { CONSOLE_API } from '../_components/types';
import s from '../_components/console.module.css';

type Security = 'starttls' | 'ssl' | 'none';
interface MailSettings {
  source: 'console' | 'env';
  enabled: boolean;
  host: string | null;
  port: number;
  security: Security;
  username: string | null;
  has_password: boolean;
  from_name: string | null;
  from_email: string | null;
  support_email: string | null;
  updated_at: string | null;
  updated_by_name: string | null;
}
interface Values {
  enabled: boolean; host: string; port: string; security: Security; username: string; password: string;
  from_name: string; from_email: string; support_email: string;
}

const SECURITY_OPTIONS = [
  { value: 'starttls', label: 'STARTTLS · port 587' },
  { value: 'ssl', label: 'SSL/TLS · port 465' },
  { value: 'none', label: 'None (not safe)' },
];
const DEFAULT_PORT: Record<Security, string> = { starttls: '587', ssl: '465', none: '25' };

const toValues = (m: MailSettings): Values => ({
  enabled: m.enabled, host: m.host || '', port: String(m.port || 587), security: m.security, username: m.username || '', password: '',
  from_name: m.from_name || '', from_email: m.from_email || '', support_email: m.support_email || '',
});

function validate(v: Values) {
  const port = Number(v.port);
  return {
    host: v.enabled && !v.host.trim() ? 'Enter the SMTP server, like smtp.gmail.com' : undefined,
    port: !Number.isInteger(port) || port < 1 || port > 65535 ? 'Enter a port from 1 to 65535' : undefined,
    from_email: v.enabled && !v.from_email.trim() ? 'Enter the address emails come from'
      : v.from_email.trim() && !isEmail(v.from_email.trim()) ? 'Enter a valid email address' : undefined,
    support_email: v.support_email.trim() && !isEmail(v.support_email.trim()) ? 'Enter a valid email address' : undefined,
  };
}

export default function EmailSettingsPage() {
  const res = useResource<{ item: MailSettings }>(`${CONSOLE_API}/settings/email`);
  return (
    <div className={s.page}>
      <PageHeader
        title="Email settings"
        description="The mail server TRUTAG Signal uses for password reset links, alerts and daily summaries."
      />
      {res.error ? (
        <ErrorState title="We couldn’t load the email settings." onRetry={res.reload} />
      ) : !res.data ? (
        <div className={`card ${s.formNarrow}`} aria-busy="true"><Skeleton height={40} /><Skeleton height={40} /><Skeleton height={40} /></div>
      ) : (
        <EmailForm settings={res.data.item} onSaved={(item) => res.setData({ item })} />
      )}
    </div>
  );
}

function EmailForm({ settings, onSaved }: { settings: MailSettings; onSaved: (m: MailSettings) => void }) {
  const toast = useToast();
  const { me } = useConsoleMe();
  const root = useRef<HTMLFormElement>(null);
  const [v, setV] = useState<Values>(() => toValues(settings));
  const [clearPassword, setClearPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [testTo, setTestTo] = useState(me.email);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const val = useValidation(v, validate, { root });
  const set = <K extends keyof Values>(k: K, x: Values[K]) => setV((o) => ({ ...o, [k]: x }));

  useEffect(() => { setV(toValues(settings)); setClearPassword(false); }, [settings]);
  const saved = toValues(settings);
  const dirty = !busy && (clearPassword || (Object.keys(saved) as Array<keyof Values>).some((k) => String(v[k]).trim() !== String(saved[k]).trim()));

  const body = () => ({
    enabled: v.enabled, host: v.host.trim(), port: Number(v.port), security: v.security, username: v.username.trim(),
    // '' keeps the saved password, null removes it.
    password: clearPassword ? null : v.password,
    from_name: v.from_name.trim(), from_email: v.from_email.trim(), support_email: v.support_email.trim(),
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!val.submit()) return;
    setBusy(true); setBanner(null);
    try {
      const r = await api<{ item: MailSettings }>(`${CONSOLE_API}/settings/email`, { method: 'PUT', body: body() });
      onSaved(r.item);
      toast('Email settings saved. New emails use them straight away');
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setTestResult(null);
    if (!isEmail(testTo.trim())) { setTestResult({ ok: false, text: 'Enter a valid email address to send the test to.' }); return; }
    setTesting(true);
    try {
      const r = await api<{ ok: boolean; error?: string }>(`${CONSOLE_API}/settings/email/test`, { method: 'POST', body: { ...body(), to: testTo.trim() } });
      setTestResult(r.ok
        ? { ok: true, text: `Test email sent to ${testTo.trim()}. Check the inbox (and spam folder).` }
        : { ok: false, text: `The test email wasn’t sent. ${r.error || 'The mail server didn’t accept it.'}` });
    } catch (err) {
      setTestResult({ ok: false, text: isApiError(err) ? err.message : messageOf(err) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <form ref={root} className="stack-lg" onSubmit={submit} noValidate>
      <LeaveGuard dirty={dirty} title="Leave without saving the email settings?">
        Your changes are lost. Emails keep using the saved settings.
      </LeaveGuard>
      {settings.source === 'env' ? (
        <Banner tone="info" title="Using the server’s .env file.">
          These values come from the API’s .env file. Save this page once and the console settings take over.
        </Banner>
      ) : null}
      {banner ? <Banner tone="danger">{banner}</Banner> : null}

      <div className={`${s.cards2} ${s.cardsTop}`}>
        <section className={`card stack ${s.cq}`} aria-labelledby="em-server">
          <h2 id="em-server">Mail server (SMTP)</h2>
          <Checkbox switch label="Send emails" checked={v.enabled} onCheckedChange={(x) => set('enabled', x)}
            description={v.enabled ? 'Emails go out through this server.' : 'Off: emails stay in the outbox and nobody receives them.'} />
          <TextInput label="SMTP server" tip="The address of your email provider’s outgoing mail server, from their setup guide." value={v.host} maxLength={190} autoComplete="off" placeholder="smtp.gmail.com" required={v.enabled}
            error={val.errors.host} onValueChange={(x) => set('host', x)} />
          <div className="form-grid">
            <Select label="Security" tip="How the connection to the mail server is encrypted. Your provider says which one to use." value={v.security} options={SECURITY_OPTIONS}
              onValueChange={(x) => setV((o) => ({ ...o, security: x as Security, port: o.port === DEFAULT_PORT[o.security] ? DEFAULT_PORT[x as Security] : o.port }))} />
            <TextInput label="Port" tip="Usually 587 for STARTTLS or 465 for SSL/TLS. It changes with Security unless you typed your own." type="number" inputMode="numeric" min={1} max={65535} value={v.port} required
              error={val.errors.port} onValueChange={(x) => set('port', x.replace(/\D/g, ''))} />
          </div>
          <div className="form-grid">
            <TextInput label="Username" tip="The login for the mail server, usually the full email address of the sending account." optional value={v.username} maxLength={190} autoComplete="off" placeholder="Usually your email"
              onValueChange={(x) => set('username', x)} />
            <PasswordInput label="Password" tip="Stored encrypted. Leave empty to keep the saved one; for Gmail use an app password." optional value={v.password} autoComplete="new-password" disabled={clearPassword}
              placeholder={settings.has_password ? '•••••••• (saved)' : ''} onValueChange={(x) => set('password', x)} />
          </div>
          <p className="caption muted">
            {settings.has_password ? 'Leave the password empty to keep the saved one. ' : ''}For Gmail, use an app password, not your normal password.
          </p>
          {settings.has_password ? (
            <Checkbox label="Remove the saved password" checked={clearPassword} onCheckedChange={setClearPassword} />
          ) : null}
        </section>

        <div className="stack-lg">
          <section className={`card stack ${s.cq}`} aria-labelledby="em-sender">
            <h2 id="em-sender">Sender</h2>
            <div className="form-grid">
              <TextInput label="From name" tip="The sender name people see in their inbox." optional value={v.from_name} maxLength={120} autoComplete="off" placeholder="TRUTAG Signal"
                onValueChange={(x) => set('from_name', x)} />
              <TextInput label="From email" tip="The address emails are sent from. Most providers require it to match the login account." type="email" value={v.from_email} maxLength={190} autoComplete="off" placeholder="no-reply@iinovontrutag.com"
                required={v.enabled} error={val.errors.from_email} onValueChange={(x) => set('from_email', x)} />
            </div>
            <TextInput label="Support email" type="email" optional value={v.support_email} maxLength={190} autoComplete="off"
              placeholder="support@iinovontrutag.com" hint="Shown at the bottom of every email."
              error={val.errors.support_email} onValueChange={(x) => set('support_email', x)} />
          </section>

          <section className="card stack" aria-labelledby="em-test">
            <h2 id="em-test">Send a test email</h2>
            <p className="caption muted">Uses the values in this form, even before you save them.</p>
            <div className={s.pwRow}>
              <TextInput label="Send the test to" type="email" value={testTo} maxLength={190} autoComplete="email" onValueChange={setTestTo} />
              <Button icon="mail" data-tip="Sends one email with the settings in this form, without saving them. The attempt is logged." onClick={test} loading={testing} loadingText="Sending…">Send test</Button>
            </div>
            {testResult ? <Banner tone={testResult.ok ? 'success' : 'danger'}>{testResult.text}</Banner> : null}
          </section>
        </div>
      </div>

      <div className="form-actions">
        <Button variant="primary" type="submit" loading={busy} loadingText="Saving…">Save email settings</Button>
        {settings.source === 'console' && settings.updated_at ? (
          <span className="caption muted">Last changed {fmtDateTime(settings.updated_at)}{settings.updated_by_name ? ` by ${settings.updated_by_name}` : ''}</span>
        ) : null}
      </div>
    </form>
  );
}
