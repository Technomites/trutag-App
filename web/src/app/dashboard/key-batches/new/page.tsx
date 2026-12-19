'use client';
/** X_NewKeyBatch: code (2–12 letters or digits) + label type. Keys are made on the server and never leave it. */
import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { Banner, Button, ButtonLink, InfoTip, PageHeader, RadioCards, TextInput, useToast } from '@/ui';
import { RequirePermission } from '@/ui/shells/DashboardShell';
import { type LabelType } from '../../_data/signal-types';
import s from '../../_data/signal.module.css';

export default function NewKeyBatchPage() {
  return (
    <RequirePermission module="key_batches" action="create">
      <NewKeyBatch />
    </RequirePermission>
  );
}

interface Values { code: string; label_type: LabelType }

function validate(v: Values): Errors {
  const code = v.code.trim();
  if (!code) return { code: 'Enter a key batch code' };
  if (!/^[A-Za-z0-9]{2,12}$/.test(code)) return { code: 'Use 2–12 letters or digits, no spaces' };
  return {};
}

function NewKeyBatch() {
  const router = useRouter();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({ code: '', label_type: 'ntag424_plain' });
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const validator = useCallback(validate, []);
  const v = useValidation(values, validator, { root: formRef });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!v.submit()) return;
    const code = values.code.trim().toUpperCase();
    setSaving(true);
    try {
      await api('/api/key-batches', { method: 'POST', body: { code, label_type: values.label_type } });
      toast(`Key batch ${code} created`);
      router.push('/dashboard/key-batches');
    } catch (err) {
      setSaving(false);
      if (!v.serverError(err)) setBanner(messageOf(err));
    }
  };

  return (
    <div className={s.page}>
      <PageHeader
        back={{ href: '/dashboard/key-batches', label: 'Key batches' }}
        title="New key batch"
        description="One set of keys for one production run. Holds up to 10,000 tags."
      />
      <form ref={formRef} className={`card ${s.kbForm}`} onSubmit={onSubmit} noValidate aria-label="New key batch">
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput
          label="Key batch code"
          value={values.code}
          onValueChange={(x) => setValues((o) => ({ ...o, code: x.toUpperCase() }))}
          maxLength={12}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus
          hint="2–12 letters or digits. It goes into every tag’s link, so keep it short."
          error={v.errors.code}
        />
        <RadioCards
          legend={<>Label type <InfoTip label="Label type" tip="The kind of NFC label these keys are for. It can’t be changed once the key batch is made." /></>}
          name="label_type"
          value={values.label_type}
          onValueChange={(x) => setValues((o) => ({ ...o, label_type: x as LabelType }))}
          error={v.errors.label_type}
          options={[
            { value: 'ntag424_plain', title: 'NTAG 424 DNA · plain label', description: 'A sticker label for the product or its box.' },
            { value: 'ntag424_tagtamper', title: 'NTAG 424 DNA TagTamper · seal loop', description: 'A seal with a loop that shows when the pack has been opened.' },
          ]}
        />
        <div className={`form-actions ${s.kbFoot}`}>
          <Button type="submit" variant="primary" loading={saving} loadingText="Creating…">Create key batch</Button>
          <ButtonLink href="/dashboard/key-batches">Cancel</ButtonLink>
          <span className={s.kbFootNote}>Keys are made on the server and never leave it.</span>
        </div>
      </form>
    </div>
  );
}
