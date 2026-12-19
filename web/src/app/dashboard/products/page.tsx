'use client';
/** X_Products + X_EmptyProducts: list, search, filters, row menu Edit / Duplicate / Delete, CSV. */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, isApiError } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { useList } from '@/lib/useList';
import {
  Button, ButtonLink, ConfirmDialog, DataTable, Dialog, EmptyState, PageHeader, Pagination, Select, TextInput, Toolbar, countLine,
  RowMenu, useToast, type Column,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { CsvButton, Num } from '../_data/signal-shared';
import { cantDeleteText } from '../_data/products-helpers';
import { ProductsTabs, useCategoryOptions } from '../_data/categories';
import { unwrapItem, type Product } from '../_data/signal-types';
import s from '../_data/signal.module.css';

export default function ProductsPage() {
  return (
    <RequirePermission module="products">
      <ProductsInner />
    </RequirePermission>
  );
}

function ProductsInner() {
  const { can } = useMe();
  const router = useRouter();
  const toast = useToast();
  const list = useList<Product>('/api/products', { sort: 'name', dir: 'asc', filters: { category_id: '', gtin: '', tags_min: '', taps_min: '' }, urlState: true });
  const categories = useCategoryOptions();
  const [del, setDel] = useState<Product | null>(null);
  const [blocked, setBlocked] = useState<{ p: Product; text: string } | null>(null);

  const canCreate = can('products', 'create');
  const canEdit = can('products', 'edit');
  const canDelete = can('products', 'delete');

  const duplicate = async (p: Product) => {
    try {
      const copy = unwrapItem<Product>(await api(`/api/products/${p.id}/duplicate`, { method: 'POST', body: {} }));
      toast('Copy made. Give it its own SKU');
      router.push(`/dashboard/products/${copy.id}?dup=1`);
    } catch (e) {
      toast(messageOf(e));
    }
  };

  const askDelete = (p: Product) => {
    if (p.tags || p.batches) setBlocked({ p, text: cantDeleteText(p) });
    else setDel(p);
  };

  const columns: Column<Product>[] = [
    { key: 'name', header: 'Product', sortable: true, render: (p) => <Link href={`/dashboard/products/${p.id}`} className={`${s.strong} ${s.cellWrap}`}>{p.name}</Link> },
    { key: 'sku', header: 'SKU', sortable: true, nowrap: true, help: 'Your own stock code for the product; each product needs a different one.' },
    { key: 'gtin', header: 'GTIN', nowrap: true, help: 'The 8 to 14 digit number under the product’s barcode, if it has one.', render: (p) => (p.gtin ? <span className="num">{p.gtin}</span> : <span className={s.mutedText}>Not set</span>) },
    {
      key: 'category', header: 'Category', help: 'Your own grouping. Manage the list on the Categories tab.',
      render: (p) => (p.category_id ? <Link href={`/dashboard/products?category_id=${p.category_id}`} onClick={(e) => { e.preventDefault(); list.setFilter('category_id', String(p.category_id)); }} data-tip="Show only this category">{p.category}</Link> : <span className={s.mutedText}>—</span>),
    },
    { key: 'tags', header: 'Tags', sortable: true, align: 'right', help: 'Tags encoded so far across all batches of this product.', render: (p) => <Num n={p.tags} /> },
    { key: 'taps', header: 'Taps', sortable: true, align: 'right', help: 'Total taps on this product’s tags, all time.', render: (p) => <Num n={p.taps} /> },
  ];

  const firstRun = !list.loading && !list.error && !list.filtered && list.total === 0;

  return (
    <div className={s.page}>
      <PageHeader
        title="Products"
        description={firstRun ? 'What each tag points to.' : 'What each tag points to. Open one to edit what customers see.'}
        actions={canCreate && !firstRun ? <ButtonLink href="/dashboard/products/new" variant="primary" icon="plus">New product</ButtonLink> : null}
      />
      <ProductsTabs value="products" />

      {firstRun ? (
        <section className="card">
          <EmptyState
            title="Add your first product"
            action={canCreate ? <ButtonLink href="/dashboard/products/new" variant="primary" icon="plus">New product</ButtonLink> : undefined}
          >
            A product is what customers see after a tap: its name, SKU and details. You need one before you can make a batch of tags.
          </EmptyState>
        </section>
      ) : (
        <DataTable<Product>
          caption="Products"
          toolbar={
            <Toolbar
              search={{ value: list.q, onChange: list.setQ, placeholder: 'Name, SKU or GTIN' }}
              activeCount={list.activeCount}
              defaultOpen={list.activeCount > 0}
              onClearAll={list.clearAll}
              count={list.loading && !list.items.length ? null : countLine(list.total, list.allTotal, list.filtered, ['product', 'products'])}
              actions={can('products', 'export') ? <CsvButton path="/api/products" query={list.query} fallbackName="products.csv" tip="Downloads the products matching your search and filters; the export is recorded in the audit log." /> : null}
              filters={
                <>
                  <Select
                    label="Category"
                    value={list.filters.category_id}
                    onValueChange={(v) => list.setFilter('category_id', v)}
                    placeholder={categories.loading ? 'Loading…' : 'Any'}
                    options={[
                      ...categories.items.map((c) => ({ value: String(c.id), label: c.name })),
                      // Keeps a filter from a link readable until the list arrives.
                      ...(list.filters.category_id && list.filters.category_id !== 'none' && !categories.items.some((c) => String(c.id) === list.filters.category_id)
                        ? [{ value: list.filters.category_id, label: categories.loading ? 'Loading…' : 'Deleted category' }] : []),
                      { value: 'none', label: 'No category' },
                    ]}
                  />
                  <Select
                    label="GTIN"
                    value={list.filters.gtin}
                    onValueChange={(v) => list.setFilter('gtin', v)}
                    placeholder="Any"
                    options={[{ value: 'set', label: 'Set' }, { value: 'not_set', label: 'Not set' }]}
                  />
                  <TextInput label="Tags, at least" type="number" min={0} inputMode="numeric" placeholder="0" value={list.filters.tags_min} onValueChange={(v) => list.setFilter('tags_min', v)} />
                  <TextInput label="Taps, at least" type="number" min={0} inputMode="numeric" placeholder="0" value={list.filters.taps_min} onValueChange={(v) => list.setFilter('taps_min', v)} />
                </>
              }
            />
          }
          columns={columns}
          rows={list.items}
          rowKey={(p) => p.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.retry}
          errorTitle="We couldn’t load products."
          filtered={list.filtered}
          onClearFilters={list.clearAll}
          sort={list.sort}
          onSortChange={list.setSort}
          rowHref={(p) => `/dashboard/products/${p.id}`}
          rowMenu={(p) => (
            <RowMenu
              label={`Actions for ${p.name}`}
              items={[
                canEdit
                  ? { label: 'Edit product', icon: 'edit', href: `/dashboard/products/${p.id}`, tip: 'Change its name, SKU, GTIN and details.' }
                  : { label: 'Open product', icon: 'eye', href: `/dashboard/products/${p.id}`, tip: 'See its details.' },
                { label: 'Duplicate product', icon: 'copy', onSelect: () => void duplicate(p), visible: canCreate, tip: 'Makes a copy with the same details for you to give its own SKU.' },
                {
                  label: 'Delete product', icon: 'trash', danger: true, onSelect: () => askDelete(p), visible: canDelete,
                  disabled: !!(p.tags || p.batches), reason: p.tags || p.batches ? cantDeleteText(p) : undefined,
                  tip: 'Removes it after you confirm. Only products with no tags or batches can be deleted.',
                },
              ]}
            />
          )}
          footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="products" />}
        />
      )}

      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={del ? `Delete “${del.name}”?` : ''}
        confirmLabel="Delete product"
        busyLabel="Deleting…"
        onConfirm={async () => {
          if (!del) return;
          try {
            await api(`/api/products/${del.id}`, { method: 'DELETE' });
          } catch (e) {
            if (isApiError(e) && e.status === 409) {
              const p = del;
              setDel(null);
              setBlocked({ p, text: e.message || cantDeleteText({ tags: p.tags || 1, batches: p.batches }) });
              return;
            }
            throw e;
          }
          toast(`“${del.name}” deleted`);
          list.reload();
        }}
      >
        It has no tags or batches, so no customer will notice. This can’t be undone.
      </ConfirmDialog>

      <Dialog
        open={!!blocked}
        onClose={() => setBlocked(null)}
        title={blocked ? `“${blocked.p.name}” can’t be deleted` : ''}
        description={blocked?.text}
        footer={<Button variant="primary" onClick={() => setBlocked(null)} data-autofocus>OK</Button>}
      />
    </div>
  );
}
