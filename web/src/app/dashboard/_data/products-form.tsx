'use client';
/** X_ProductEdit: create / edit a product with a live "On a customer's phone" preview. */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { fmtNumber } from '@/lib/format';
import {
  Banner, Button, ButtonLink, ConfirmDialog, Dialog, IconButton, PageHeader, Select, TextInput, useToast, useUnsavedChanges,
} from '@/ui';
import { useMe } from '@/ui/shells/DashboardShell';
import { CategoryDialog, useCategoryOptions } from './categories';
import { cantDeleteText } from './products-helpers';
import { unwrapItem, type Product } from './signal-types';
import s from './signal.module.css';

const MAX_DETAILS = 8;
let rowSeq = 0;
interface DetailRow { key: number; label: string; value: string }
/** category_id: '' = No category, otherwise the id as text (the Select's value). */
interface Values { name: string; sku: string; gtin: string; category_id: string; url: string; details: DetailRow[] }

const toValues = (p: Product | null): Values => ({
  name: p?.name ?? '',
  sku: p?.sku ?? '',
  gtin: p?.gtin ?? '',
  category_id: p?.category_id ? String(p.category_id) : '',
  url: p?.url ?? '',
  details: (p?.details?.length ? p.details : [{ label: '', value: '' }]).map((d) => ({ key: ++rowSeq, label: d.label, value: d.value })),
});

const snapshot = (v: Values) => JSON.stringify({ ...v, details: v.details.map((d) => [d.label.trim(), d.value.trim()]).filter((d) => d[0] || d[1]) });

const GTIN_RE = /^(\d{8}|\d{12}|\d{13}|\d{14})$/;
const URL_RE = /^https?:\/\/[^\s.]+\.[^\s]+$/;

function validate(v: Values): Errors {
  const e: Errors = {};
  if (!v.name.trim()) e.name = 'Enter the product name';
  if (!v.sku.trim()) e.sku = 'Enter the SKU';
  const g = v.gtin.replace(/\s/g, '');
  if (g && !GTIN_RE.test(g)) e.gtin = 'A GTIN is 8, 12, 13 or 14 digits';
  const u = v.url.trim();
  if (u && !URL_RE.test(u)) e.url = 'Start with https:// and use a full address';
  v.details.forEach((d, i) => {
    const a = d.label.trim(), b = d.value.trim();
    if (a && !b) e[`details.${i}.value`] = 'Fill in both the label and the value, or remove this detail';
    else if (!a && b) e[`details.${i}.label`] = 'Fill in both the label and the value, or remove this detail';
  });
  return e;
}

export interface ProductFormProps {
  /** null = new product. */
  product: Product | null;
  /** Focus SKU on open (after Duplicate). */
  focusSku?: boolean;
}

export function ProductForm({ product, focusSku }: ProductFormProps) {
  const { me, can } = useMe();
  const router = useRouter();
  const toast = useToast();
  const isNew = !product;
  const readOnly = isNew ? !can('products', 'create') : !can('products', 'edit');
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>(() => toValues(product));
  const [baseline, setBaseline] = useState(() => snapshot(toValues(product)));
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [mode, setMode] = useState<'genuine' | 'not_genuine'>('genuine');
  const [askDelete, setAskDelete] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const categories = useCategoryOptions();
  const [newCategory, setNewCategory] = useState(false);

  const validator = useCallback(validate, []);
  const v = useValidation(values, validator, { root: formRef });
  const dirty = !readOnly && snapshot(values) !== baseline;
  useUnsavedChanges(dirty && !saving);

  const set = <K extends keyof Values>(k: K, val: Values[K]) => setValues((x) => ({ ...x, [k]: val }));
  const setDetail = (i: number, patch: Partial<DetailRow>) =>
    setValues((x) => ({ ...x, details: x.details.map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  const addDetail = () => {
    setValues((x) => (x.details.length >= MAX_DETAILS ? x : { ...x, details: [...x.details, { key: ++rowSeq, label: '', value: '' }] }));
    requestAnimationFrame(() => {
      const ins = formRef.current?.querySelectorAll<HTMLInputElement>('[data-detail-label]');
      ins?.[ins.length - 1]?.focus();
    });
  };
  const removeDetail = (i: number) => setValues((x) => ({ ...x, details: x.details.filter((_, j) => j !== i) }));
  const moveDetail = (i: number, d: -1 | 1) => setValues((x) => {
    const j = i + d;
    if (j < 0 || j >= x.details.length) return x;
    const next = [...x.details];
    [next[i], next[j]] = [next[j], next[i]];
    return { ...x, details: next };
  });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!v.submit()) return;
    const body = {
      name: values.name.trim(),
      sku: values.sku.trim(),
      gtin: values.gtin.replace(/\s/g, '') || null,
      category_id: values.category_id ? Number(values.category_id) : null,
      url: values.url.trim() || null,
      details: values.details.map((d) => ({ label: d.label.trim(), value: d.value.trim() })).filter((d) => d.label && d.value),
    };
    setSaving(true);
    try {
      const res = await api(isNew ? '/api/products' : `/api/products/${product!.id}`, { method: isNew ? 'POST' : 'PATCH', body });
      const saved = unwrapItem<Product>(res);
      setBaseline(snapshot(values));
      if (isNew) {
        const id = saved?.id;
        toast(`“${body.name}” created`, can('batches', 'create') && id ? {
          action: { label: 'Make a batch', onClick: () => router.push(`/dashboard/batches?new=1&product=${id}`) },
        } : undefined);
      } else {
        toast('Product saved');
      }
      router.push('/dashboard/products');
    } catch (err) {
      setSaving(false);
      if (!v.serverError(err)) setBanner(messageOf(err));
    }
  };

  const onDeleteClick = () => {
    if (!product) return;
    if (product.tags || product.batches) setBlocked(cantDeleteText(product));
    else setAskDelete(true);
  };

  const previewRows = useMemo(() => {
    const rows: Array<[string, string]> = [['Serial', `${me.client.code || 'IIN'}-000001`], ['SKU', values.sku.trim() || '—'], ['Batch', 'B001']];
    for (const d of values.details) if (d.label.trim() && d.value.trim()) rows.push([d.label.trim(), d.value.trim()]);
    return rows;
  }, [values, me.client.code]);

  const sub = isNew
    ? `${me.client.name} · not saved yet`
    : `${me.client.name} · ${fmtNumber(product!.tags)} ${product!.tags === 1 ? 'tag' : 'tags'} · ${fmtNumber(product!.taps)} ${product!.taps === 1 ? 'tap' : 'taps'}`;

  return (
    <div className={s.page}>
      <PageHeader
        back={{ href: '/dashboard/products', label: 'Products' }}
        title={isNew ? 'New product' : product!.name}
        description={sub}
      />
      {readOnly ? <Banner tone="info">Your role can view this product but not change it.</Banner> : null}

      <div className={s.editLayout}>
        <form ref={formRef} className={s.editMain} onSubmit={onSubmit} noValidate aria-label={isNew ? 'New product' : `Edit ${product!.name}`}>
          {banner ? <Banner tone="danger">{banner}</Banner> : null}
          <fieldset className={`card ${s.fieldset}`} disabled={readOnly}>
            <legend className="visually-hidden">Product</legend>
            <h2 className={s.sectionTitle} aria-hidden="true">Product</h2>
            <div className={s.fieldsGrid}>
              <TextInput
                fieldClassName={s.span3} label="Name" value={values.name} onValueChange={(x) => set('name', x)}
                maxLength={80} required error={v.errors.name} autoFocus={isNew}
              />
              <TextInput
                label="SKU" value={values.sku} onValueChange={(x) => set('sku', x)} maxLength={40} required
                tip="Your own stock code; no two of your products can share one. Shown on the Genuine page."
                error={v.errors.sku} autoFocus={!!focusSku} autoComplete="off"
              />
              <TextInput
                label="GTIN" optional value={values.gtin} onValueChange={(x) => set('gtin', x)} inputMode="numeric" maxLength={14}
                hint="Only if you have a GS1 barcode." tip="The 8, 12, 13 or 14 digits printed under the product’s barcode." error={v.errors.gtin} autoComplete="off"
              />
              <Select
                label="Category" optional value={values.category_id} onValueChange={(x) => set('category_id', x)} error={v.errors.category_id}
                options={[
                  { value: '', label: categories.loading ? 'Loading categories…' : 'No category' },
                  ...categories.items.map((c) => ({ value: String(c.id), label: c.name })),
                  // The saved category stays readable even before (or if) the list loads.
                  ...(product?.category_id && values.category_id === String(product.category_id) && !categories.items.some((c) => c.id === product.category_id)
                    ? [{ value: String(product.category_id), label: product.category ?? 'Current category' }] : []),
                ]}
                tip="Your own grouping for the products list and filters. Customers don’t see it."
                hint={categories.error
                  ? <>We couldn’t load your categories. <button type="button" className={s.labelLink} onClick={() => void categories.reload()}>Try again</button></>
                  : (
                    <span className={s.hintLinks}>
                      {!readOnly && can('products', 'create') ? (
                        <button type="button" className={s.labelLink} onClick={() => setNewCategory(true)} data-tip="Add a category to your list and pick it for this product">+ New category</button>
                      ) : null}
                      <Link href="/dashboard/products/categories" data-tip="Open the Categories tab: rename, describe or delete categories">Manage categories</Link>
                    </span>
                  )}
              />
              <TextInput
                fieldClassName={s.span3} label="Product web address" optional type="url" inputMode="url" value={values.url}
                onValueChange={(x) => set('url', x)} placeholder="https://www.example.com/…"
                hint="Shows a More about this product link on the Genuine page." tip="Must start with https://. Customers only see it after a genuine tap." error={v.errors.url}
              />
            </div>
          </fieldset>

          <fieldset className={`card ${s.fieldset}`} disabled={readOnly}>
            <legend className={`${s.sectionTitle} ${s.legendInside}`}>Details customers see <span className={s.sectionSub}>· up to {MAX_DETAILS}</span></legend>
            {v.errors.details ? <Banner tone="danger">{v.errors.details}</Banner> : null}
            <ul className={s.detailRows} aria-label="Details">
              {values.details.map((d, i) => (
                <li key={d.key} className={s.detailRow}>
                  <TextInput
                    label={`Detail ${i + 1} label`} hideLabel value={d.label} onValueChange={(x) => setDetail(i, { label: x })}
                    maxLength={30} placeholder="Label, like Material" error={v.errors[`details.${i}.label`]} data-detail-label=""
                  />
                  <TextInput
                    label={`Detail ${i + 1} value`} hideLabel value={d.value} onValueChange={(x) => setDetail(i, { value: x })}
                    maxLength={60} placeholder="Value, like Steel" error={v.errors[`details.${i}.value`]}
                  />
                  {!readOnly ? (
                    <div className={s.detailBtns}>
                      <IconButton icon="chevron-up" label={`Move detail ${i + 1} up`} disabled={i === 0} onClick={() => moveDetail(i, -1)} />
                      <IconButton icon="chevron-down" label={`Move detail ${i + 1} down`} disabled={i === values.details.length - 1} onClick={() => moveDetail(i, 1)} />
                      <IconButton icon="close" label={`Remove detail ${i + 1}${d.label ? ` (${d.label})` : ''}`} onClick={() => removeDetail(i)} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            {!readOnly ? (
              <Button icon={values.details.length >= MAX_DETAILS ? undefined : 'plus'} onClick={addDetail} disabled={values.details.length >= MAX_DETAILS}>
                {values.details.length >= MAX_DETAILS ? `${MAX_DETAILS} details is the most` : 'Add detail'}
              </Button>
            ) : null}
          </fieldset>

          <div className={s.formFoot}>
            {!readOnly ? (
              <Button type="submit" variant="primary" loading={saving} loadingText={isNew ? 'Creating…' : 'Saving…'}>
                {isNew ? 'Create product' : 'Save product'}
              </Button>
            ) : null}
            <ButtonLink href="/dashboard/products">{readOnly ? 'Back to products' : 'Cancel'}</ButtonLink>
            {!isNew && can('products', 'delete') ? (
              <span className={s.formFootEnd}><Button variant="danger" icon="trash" onClick={onDeleteClick}>Delete product</Button></span>
            ) : null}
          </div>
        </form>

        <aside className={s.preview} aria-labelledby="pv-title">
          <div className={s.previewHead}>
            <h2 id="pv-title" className={s.previewTitle}>On a customer’s phone</h2>
            <Select
              id="pv-mode" label="Preview result" hideLabel fieldClassName={s.previewSelect}
              data-tip="Preview what a customer sees after a genuine tap or a failed one."
              value={mode} onValueChange={(v) => setMode(v as typeof mode)}
              options={[{ value: 'genuine', label: 'Genuine' }, { value: 'not_genuine', label: 'Not genuine' }]}
            />
          </div>
          <div className={s.phone} aria-hidden="true">
            <div className={`${s.phoneHead} ${mode === 'genuine' ? s.phoneHeadGenuine : s.phoneHeadNot}`}>
              <p className={s.phoneEyebrow}>TRUTAG checked this tag</p>
              <p className={s.phoneWord}>{mode === 'genuine' ? 'Genuine' : 'Not genuine'}</p>
            </div>
            <div className={s.phoneBody}>
              {mode === 'genuine' ? (
                <>
                  <p className={s.phoneBrand}>{me.client.name}</p>
                  <p className={s.phoneName}>{values.name.trim() || 'Product name'}</p>
                  <dl className={s.phoneFacts}>
                    {previewRows.map(([a, b], i) => <div key={i}><dt>{a}</dt><dd>{b}</dd></div>)}
                  </dl>
                  <div className={s.phoneBtns}><span className={s.phoneBtnMain}>Register warranty</span><span className={s.phoneBtnAlt}>Report</span></div>
                </>
              ) : (
                <>
                  <p className={s.phoneName}>This tag didn’t pass the check.</p>
                  <p className={s.mutedText}>Product details are not shown. The customer can report where they found it.</p>
                  <div className={s.phoneBtns}><span className={s.phoneBtnMain}>Report</span></div>
                </>
              )}
            </div>
          </div>
          <p className={s.mutedText}>Updates as you type. Not saved until you press Save.</p>
        </aside>
      </div>

      <CategoryDialog
        open={newCategory}
        onClose={() => setNewCategory(false)}
        onSaved={(c) => { categories.add(c); set('category_id', String(c.id)); }}
      />

      {product ? (
        <>
          <ConfirmDialog
            open={askDelete}
            onClose={() => setAskDelete(false)}
            title={`Delete “${product.name}”?`}
            confirmLabel="Delete product"
            busyLabel="Deleting…"
            onConfirm={async () => {
              try {
                await api(`/api/products/${product.id}`, { method: 'DELETE' });
              } catch (e) {
                if (isApiError(e) && e.status === 409) { setAskDelete(false); setBlocked(e.message || cantDeleteText({ tags: product.tags || 1, batches: product.batches })); return; }
                throw e;
              }
              setBaseline(snapshot(values));
              toast(`“${product.name}” deleted`);
              router.push('/dashboard/products');
            }}
          >
            It has no tags or batches, so no customer will notice. This can’t be undone.
          </ConfirmDialog>
          <Dialog
            open={!!blocked}
            onClose={() => setBlocked(null)}
            title={`“${product.name}” can’t be deleted`}
            description={blocked}
            footer={<Button variant="primary" onClick={() => setBlocked(null)} data-autofocus>OK</Button>}
          />
        </>
      ) : null}
    </div>
  );
}
