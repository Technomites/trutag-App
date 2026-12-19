'use client';
/** Product categories: the client's own list. Shared by the Categories page, the Products list filter and the product form. */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type ListResponse } from '@/lib/api';
import { messageOf, useValidation, type Errors } from '@/lib/forms';
import { Banner, Button, Dialog, Tabs, TextInput, Textarea, useToast } from '@/ui';
import { useMe } from '@/ui/shells/DashboardShell';
import { unwrapItem } from './signal-types';
import s from './signal.module.css';

export interface ProductCategory {
  id: number;
  name: string;
  description: string | null;
  /** Products in this category (for a role limited to its own records: only their own products). */
  products: number;
  created_at: string;
}

/** Products | Categories: both pages sit under the Products sidebar item. */
export function ProductsTabs({ value }: { value: 'products' | 'categories' }) {
  return (
    <Tabs
      label="Products and categories"
      value={value}
      items={[
        { id: 'products', label: 'Products', href: '/dashboard/products' },
        { id: 'categories', label: 'Categories', href: '/dashboard/products/categories' },
      ]}
    />
  );
}

/** All of the client's categories, by name (for dropdowns). */
export function useCategoryOptions() {
  const [items, setItems] = useState<ProductCategory[] | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await api<ListResponse<ProductCategory>>('/api/product-categories', { query: { page_size: 500, sort: 'name', dir: 'asc' } });
      setItems(r.items);
      setError(false);
    } catch {
      setError(true);
      setItems((x) => x ?? []);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const add = useCallback((c: ProductCategory) => {
    setItems((x) => [...(x ?? []).filter((y) => y.id !== c.id), c].sort((a, b) => a.name.localeCompare(b.name)));
  }, []);
  return { items: items ?? [], loading: items === null, error, reload: load, add };
}

interface Values { name: string; description: string }
function validate(v: Values): Errors {
  const e: Errors = {};
  if (!v.name.trim()) e.name = 'Enter the category name';
  else if (v.name.trim().length > 80) e.name = 'Use up to 80 characters';
  if (v.description.trim().length > 255) e.description = 'Use up to 255 characters';
  return e;
}

export interface CategoryDialogProps {
  open: boolean;
  onClose: () => void;
  /** null = new category. */
  category?: ProductCategory | null;
  /** Called with the saved category (after the toast). */
  onSaved: (c: ProductCategory) => void;
}

/** New / edit category: name + description, field errors under the fields (409 "already have" under Name). */
export function CategoryDialog({ open, onClose, category = null, onSaved }: CategoryDialogProps) {
  const toast = useToast();
  const { can } = useMe();
  const isNew = !category;
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({ name: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const v = useValidation(values, validate, { root: formRef });
  const { reset } = v;

  useEffect(() => {
    if (!open) return;
    setValues({ name: category?.name ?? '', description: category?.description ?? '' });
    setBanner(null);
    setSaving(false);
    reset();
  }, [open, category, reset]);

  const readOnly = isNew ? !can('products', 'create') : !can('products', 'edit');

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!v.submit()) return;
    const body = { name: values.name.trim(), description: values.description.trim() || null };
    setSaving(true);
    try {
      const res = await api(isNew ? '/api/product-categories' : `/api/product-categories/${category!.id}`, { method: isNew ? 'POST' : 'PATCH', body });
      const saved = unwrapItem<ProductCategory>(res);
      toast(isNew ? `Category “${saved.name}” added` : 'Category saved');
      onSaved(saved);
      onClose();
    } catch (err) {
      if (!v.serverError(err)) setBanner(messageOf(err));
    } finally {
      setSaving(false);
    }
  };

  const formId = 'category-form';
  return (
    <Dialog
      open={open}
      onClose={saving ? () => {} : onClose}
      title={isNew ? 'New category' : `Edit “${category!.name}”`}
      description={isNew ? 'Group your products, like Footwear or Men · Kurta. Customers don’t see categories.' : 'Products in this category show the new name straight away.'}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>Cancel</Button>
          {!readOnly ? (
            <Button type="submit" form={formId} variant="primary" loading={saving} loadingText={isNew ? 'Adding…' : 'Saving…'}>
              {isNew ? 'Add category' : 'Save category'}
            </Button>
          ) : null}
        </>
      }
    >
      <form id={formId} ref={formRef} className={s.dialogForm} onSubmit={onSubmit} noValidate aria-label={isNew ? 'New category' : 'Edit category'}>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput
          label="Name" required value={values.name} onValueChange={(x) => setValues((y) => ({ ...y, name: x }))} maxLength={80}
          error={v.errors.name} autoComplete="off" data-autofocus disabled={readOnly}
          tip="Each category needs a different name. Capital letters don’t count as different."
        />
        <Textarea
          label="Description" optional rows={3} value={values.description} onValueChange={(x) => setValues((y) => ({ ...y, description: x }))}
          maxLength={255} error={v.errors.description} hint="A note for your team, like what goes in it." disabled={readOnly}
        />
      </form>
    </Dialog>
  );
}
