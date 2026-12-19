'use client';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { initials } from '@/lib/format';
import { Banner, Button, Card, TextInput, useToast, useUnsavedChanges } from '@/ui';
import { PasswordCard } from './_components/PasswordCard';
import { SecuritySections } from './_components/SecuritySections';
import { useMe } from '@/ui/shells/DashboardShell';
import a from '../_admin/admin.module.css';

interface Values { name: string; phone: string }

/** My profile, one page (same layout as the console's): details and change password side by side, then the history. */
export default function MyProfilePage() {
  const [historyTick, setHistoryTick] = useState(0); // reload the history after a password change
  return (
    <div className="stack-lg">
      <div className={a.profileGrid}>
        <DetailsCard />
        <PasswordCard onChanged={() => setHistoryTick((t) => t + 1)} />
      </div>
      <SecuritySections key={historyTick} />
    </div>
  );
}

/** Own name and phone. Email is shown, not edited: another Client admin changes it from Users. */
function DetailsCard() {
  const { me, reload } = useMe();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [initial, setInitial] = useState<Values>({ name: me.name, phone: me.phone ?? '' });
  const [values, setValues] = useState<Values>(initial);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const validate = useCallback((v: Values): Errors => ({ name: !v.name.trim() ? 'Enter your full name' : undefined }), []);
  const val = useValidation(values, validate, { root: formRef });
  const dirty = values.name !== initial.name || values.phone !== initial.phone;
  useUnsavedChanges(dirty && !saving);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!val.submit()) return;
    setSaving(true);
    try {
      await api('/api/me', { method: 'PATCH', body: { name: values.name.trim(), phone: values.phone.trim() || null } });
      const next = { name: values.name.trim(), phone: values.phone.trim() };
      setInitial(next); setValues(next);
      toast('Profile saved');
      void reload();
    } catch (err) {
      if (!val.serverError(err)) setBanner(messageOf(err));
    } finally { setSaving(false); }
  };

  return (
    <Card title="Details">
      <form ref={formRef} className="form" onSubmit={onSubmit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <div className="row">
          <span className={a.bigAvatar} aria-hidden="true">{initials(values.name || me.name)}</span>
          <div>
            <p><strong>{me.name}</strong></p>
            <p className="muted">{me.role.name} · {me.client.name}</p>
          </div>
        </div>
        <TextInput label="Full name" autoComplete="name" maxLength={120} value={values.name} onValueChange={(v) => setValues((x) => ({ ...x, name: v }))} error={val.errors.name} />
        <TextInput
          label="Email"
          type="email"
          value={me.email}
          readOnly
          aria-readonly="true"
          hint="You sign in with this email. To change it, ask a Client admin."
        />
        <TextInput
          label="Phone"
          optional
          type="tel"
          autoComplete="tel"
          placeholder="+92 3xx xxxxxxx"
          maxLength={30}
          value={values.phone}
          onValueChange={(v) => setValues((x) => ({ ...x, phone: v }))}
          error={val.errors.phone}
        />
        <div>
          <p className="label">Language</p>
          <p>English <span className="muted">· TRUTAG is in English only for now.</span></p>
        </div>
        <div>
          <p className="label">Time zone</p>
          <p>Asia/Karachi (Pakistan time, UTC+5) <span className="muted">· Times in the dashboard and emails use this.</span></p>
        </div>
        <div className="form-actions">
          <Button type="submit" variant="primary" loading={saving} loadingText="Saving…" disabled={!dirty && !saving}>Save changes</Button>
          {dirty ? <Button onClick={() => { setValues(initial); val.reset(); }}>Discard</Button> : null}
        </div>
      </form>
    </Card>
  );
}
