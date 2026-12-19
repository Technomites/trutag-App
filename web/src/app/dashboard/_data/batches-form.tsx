'use client';
/** X_Batches inline "New batch" form with the live serial range preview. */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { fmtNumber, isoDay } from '@/lib/format';
import { Banner, Button, ButtonLink, DateInput, IconButton, Select, TextInput, useToast } from '@/ui';
import { useMe } from '@/ui/shells/DashboardShell';
import { LABEL_TYPES, pad6, unwrapItem, type Batch, type BatchListExtras } from './signal-types';
import s from './signal.module.css';

interface Values { product_id: string; key_batch_id: string; code: string; quantity: string; serial_prefix: string; made_on: string }

function validate(v: Values): Errors {
  const e: Errors = {};
  if (!v.product_id) e.product_id = 'Choose a product';
  if (!v.key_batch_id) e.key_batch_id = 'Choose a key batch';
  if (!v.code.trim()) e.code = 'Enter a batch code';
  else if (v.code.trim().length > 20) e.code = 'Use up to 20 characters';
  if (!v.quantity.trim()) e.quantity = 'Enter a quantity';
  else if (!/^\d+$/.test(v.quantity.trim()) || +v.quantity < 1) e.quantity = 'Enter a whole number of 1 or more';
  else if (+v.quantity > 10000) e.quantity = 'A batch can hold up to 10,000 tags';
  if (!v.serial_prefix.trim()) e.serial_prefix = 'Enter a prefix';
  else if (!/^[A-Z0-9]{1,8}$/.test(v.serial_prefix.trim())) e.serial_prefix = 'Use up to 8 letters or digits';
  if (!v.made_on) e.made_on = 'Choose a date';
  else if (v.made_on < '2000-01-01' || v.made_on > isoDay(new Date(Date.now() + 366 * 86400_000))) e.made_on = 'Choose a date between 2000 and a year from today';
  return e;
}

export interface NewBatchFormProps {
  /** Next free serial number per prefix (GET /api/batches `next_serial`); null while loading. */
  nextSerial: BatchListExtras['next_serial'] | null;
  /** Products the user can make a batch for (GET /api/batches `products`); null while loading. */
  products: BatchListExtras['products'] | null;
  /** Key batches (GET /api/batches `key_batches`, retired ones left out); null while loading. */
  keyBatches: BatchListExtras['key_batches'] | null;
  /** Error loading the three lists above. */
  loadError?: string | null;
  initialProductId?: string;
  onCreated: (b: Batch) => void;
  onCancel: () => void;
}

export function NewBatchForm({ nextSerial, products: productRows, keyBatches: keyBatchRows, loadError, initialProductId, onCreated, onCancel }: NewBatchFormProps) {
  const { me } = useMe();
  const toast = useToast();
  const formRef = useRef<HTMLFormElement>(null);
  const loading = !loadError && (productRows === null || keyBatchRows === null);
  const products = useMemo(() => ({
    loading, error: loadError ?? null,
    options: (productRows ?? []).map((p) => ({ value: String(p.id), label: p.name })),
  }), [productRows, loading, loadError]);
  const keyBatches = useMemo(() => ({
    loading, error: loadError ?? null,
    // Full key batches have no room left, so they aren't offered.
    options: (keyBatchRows ?? []).filter((k) => k.status === 'active' && k.used < k.capacity).map((k) => ({
      value: String(k.id),
      label: `${k.code} · ${LABEL_TYPES[k.label_type]?.short.toLowerCase() ?? k.label_type}`,
    })),
  }), [keyBatchRows, loading, loadError]);
  const [values, setValues] = useState<Values>({
    product_id: initialProductId || '',
    key_batch_id: '',
    code: '',
    quantity: '',
    serial_prefix: me.client.code || '',
    made_on: isoDay(),
  });
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const validator = useCallback(validate, []);
  const v = useValidation(values, validator, { root: formRef });
  const set = (k: keyof Values) => (x: string) => setValues((o) => ({ ...o, [k]: x }));

  // Preselect when there is only one choice (and keep ?product=… when given).
  useEffect(() => {
    setValues((o) => ({
      ...o,
      product_id: o.product_id || (products.options.length === 1 ? products.options[0].value : ''),
      key_batch_id: o.key_batch_id || (keyBatches.options.length >= 1 ? keyBatches.options[0].value : ''),
    }));
  }, [products.options, keyBatches.options]);

  useEffect(() => {
    requestAnimationFrame(() => {
      const el = formRef.current?.querySelector<HTMLElement>(initialProductId ? '[name="code"]' : 'select');
      el?.focus();
    });
  }, [initialProductId]);

  const range = useMemo(() => {
    const q = parseInt(values.quantity, 10);
    const pre = values.serial_prefix.trim() || me.client.code || 'IIN';
    if (!nextSerial) return 'Working out the serials…';
    const first = nextSerial[pre] ?? 1;
    if (q > 0) return `Serials ${pre}-${pad6(first)} to ${pre}-${pad6(first - 1 + q)} · ${fmtNumber(q)} ${q === 1 ? 'tag' : 'tags'}`;
    return `Serials start at ${pre}-${pad6(first)}`;
  }, [values.quantity, values.serial_prefix, nextSerial, me.client.code]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!v.submit()) return;
    // Room left in the chosen key batch (the server checks again under a lock).
    const kb = keyBatchRows?.find((k) => String(k.id) === values.key_batch_id);
    if (kb && Number(values.quantity) > kb.capacity - kb.used) {
      v.setServerErrors({ quantity: `Key batch ${kb.code} has room for ${fmtNumber(Math.max(0, kb.capacity - kb.used))} more tags` });
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[name="quantity"]')?.focus());
      return;
    }
    setSaving(true);
    try {
      const res = await api('/api/batches', {
        method: 'POST',
        body: {
          product_id: Number(values.product_id),
          key_batch_id: Number(values.key_batch_id),
          code: values.code.trim(),
          quantity: Number(values.quantity),
          serial_prefix: values.serial_prefix.trim(),
          made_on: values.made_on,
        },
      });
      const b = unwrapItem<Batch>(res);
      const q = Number(values.quantity);
      toast(`Batch ${values.code.trim()} created · ${fmtNumber(q)} ${q === 1 ? 'tag' : 'tags'} ready to encode`);
      onCreated(b);
    } catch (err) {
      if (!v.serverError(err)) setBanner(messageOf(err));
    } finally {
      setSaving(false);
    }
  };

  const noProducts = !products.loading && !products.error && products.options.length === 0;
  const noKeyBatches = !keyBatches.loading && !keyBatches.error && keyBatches.options.length === 0;

  return (
    <form ref={formRef} className={s.newBatch} onSubmit={onSubmit} noValidate aria-labelledby="nb-title">
      <div className={s.newBatchHead}>
        <h2 id="nb-title">New batch</h2>
        <span className={s.mutedText} aria-live="polite">{range} · All fields are required</span>
      </div>
      {banner ? <Banner tone="danger">{banner}</Banner> : null}
      {noProducts ? (
        <Banner tone="info" actions={<ButtonLink href="/dashboard/products/new" variant="text">New product</ButtonLink>}>
          Add a product first. A batch is one production run of one product.
        </Banner>
      ) : null}
      {noKeyBatches ? (
        <Banner tone="info" actions={<ButtonLink href="/dashboard/key-batches/new" variant="text">New key batch</ButtonLink>}>
          Create a key batch first. It holds the keys for the tags in this batch.
        </Banner>
      ) : null}
      <div className={s.newBatchGrid}>
        <Select
          label="Product" name="product_id" value={values.product_id} onValueChange={set('product_id')}
          placeholder={products.loading ? 'Loading…' : 'Choose a product'} options={products.options}
          error={v.errors.product_id || products.error} disabled={products.loading}
        />
        <Select
          label="Key batch" name="key_batch_id" value={values.key_batch_id} onValueChange={set('key_batch_id')}
          placeholder={keyBatches.loading ? 'Loading…' : 'Choose a key batch'} options={keyBatches.options}
          error={v.errors.key_batch_id || keyBatches.error} disabled={keyBatches.loading}
          tip="The keys the tags are signed with: plain label, or TagTamper seal loop that shows if it was opened."
        />
        <TextInput label="Batch code" tip="Your name for this run, up to 20 characters; each batch needs a different code." name="code" value={values.code} onValueChange={set('code')} maxLength={20} autoComplete="off" error={v.errors.code} />
        <TextInput label="Quantity" tip="How many tags, up to 10,000; also limited by the room left in the chosen key batch." name="quantity" value={values.quantity} onValueChange={(x) => set('quantity')(x.replace(/[^\d]/g, ''))} inputMode="numeric" maxLength={6} autoComplete="off" error={v.errors.quantity} />
        <TextInput label="Serial prefix" tip="Up to 8 letters or digits. Serials read PREFIX-000001 onwards and carry on from earlier batches." name="serial_prefix" value={values.serial_prefix} onValueChange={(x) => set('serial_prefix')(x.toUpperCase())} maxLength={8} autoComplete="off" error={v.errors.serial_prefix} />
        <DateInput label="Made on" tip="The production date for your records; you can change it later." name="made_on" value={values.made_on} onValueChange={set('made_on')} error={v.errors.made_on} />
        <div className={s.newBatchBtns}>
          <Button type="submit" variant="primary" loading={saving} loadingText="Creating…">Create</Button>
          <IconButton icon="close" label="Cancel new batch" onClick={onCancel} />
        </div>
      </div>
    </form>
  );
}
