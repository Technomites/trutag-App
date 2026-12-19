'use client';
/** Product categories: list, search, sort, CSV; New / Edit in a dialog; Delete (moving any products to another category first). */
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { fmtDate, fmtNumber, plural } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Button, ConfirmDialog, DataTable, EmptyState, PageHeader, Pagination, RowMenu, Select, Toolbar, countLine, useToast, type Column,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { CsvButton, Num } from '../../_data/signal-shared';
import { CategoryDialog, ProductsTabs, useCategoryOptions, type ProductCategory } from '../../_data/categories';
import s from '../../_data/signal.module.css';

export default function CategoriesPage() {
  return (
    <RequirePermission module="products">
      <Categories />
    </RequirePermission>
  );
}

const productsHref = (c: ProductCategory) => `/dashboard/products?category_id=${c.id}`;

function Categories() {
  const { can, me } = useMe();
  const toast = useToast();
  const list = useList<ProductCategory>('/api/product-categories', { sort: 'name', dir: 'asc', filters: { used: '' }, urlState: true });
  const options = useCategoryOptions();
  const [edit, setEdit] = useState<ProductCategory | null | 'new'>(null);
  const [del, setDel] = useState<ProductCategory | null>(null);
  const [moveTo, setMoveTo] = useState('');

  const canCreate = can('products', 'create');
  const canEdit = can('products', 'edit');
  const canDelete = can('products', 'delete');
  // Moving products out of a category changes those products, so it needs Edit too (and access to everyone's records).
  const canMove = canEdit && me.scope !== 'own';

  const refresh = () => { list.reload(); void options.reload(); };

  const askDelete = (c: ProductCategory) => { setMoveTo(''); setDel(c); };

  const columns: Column<ProductCategory>[] = [
    {
      key: 'name', header: 'Category', sortable: true,
      render: (c) => (canEdit
        ? <button type="button" className={`${s.nameButton} ${s.cellWrap}`} onClick={() => setEdit(c)} data-tip="Edit this category">{c.name}</button>
        : <span className={`${s.strong} ${s.cellWrap}`}>{c.name}</span>),
    },
    { key: 'description', header: 'Description', render: (c) => (c.description ? <span className={s.cellWrap}>{c.description}</span> : <span className={s.mutedText}>—</span>) },
    {
      key: 'products', header: 'Products', sortable: true, align: 'right', help: 'Products in this category. Select the number to see them.',
      render: (c) => (c.products ? <Link href={productsHref(c)} data-tip={`Show the ${plural(c.products, 'product')} in this category`}><Num n={c.products} /></Link> : <span className={s.mutedText}>0</span>),
    },
    { key: 'created_at', header: 'Created', sortable: true, nowrap: true, render: (c) => fmtDate(c.created_at) },
  ];

  const firstRun = !list.loading && !list.error && !list.filtered && list.total === 0;
  const newButton = canCreate ? <Button variant="primary" icon="plus" onClick={() => setEdit('new')}>New category</Button> : null;
  const others = options.items.filter((c) => c.id !== del?.id);

  return (
    <div className={s.page}>
      <PageHeader
        title="Product categories"
        description="Your own list of categories. Each product can be in one, and you pick it on the product form."
        actions={!firstRun ? newButton : null}
      />
      <ProductsTabs value="categories" />

      {firstRun ? (
        <section className="card">
          <EmptyState title="No categories yet" action={newButton ?? undefined}>
            Categories group your products, like Footwear or Men · Kurta. Add one here or straight from the product form.
          </EmptyState>
        </section>
      ) : (
        <DataTable<ProductCategory>
          caption="Product categories"
          toolbar={
            <Toolbar
              search={{ value: list.q, onChange: list.setQ, placeholder: 'Name or description' }}
              activeCount={list.activeCount}
              defaultOpen={list.activeCount > 0}
              onClearAll={list.clearAll}
              count={list.loading && !list.items.length ? null : countLine(list.total, list.allTotal, list.filtered, ['category', 'categories'])}
              actions={can('products', 'export') ? <CsvButton path="/api/product-categories" query={list.query} fallbackName="product-categories.csv" tip="Downloads the categories matching your search, with how many products each has; the export is recorded in the audit log." /> : null}
              filters={
                <Select
                  label="Products" value={list.filters.used} onValueChange={(v) => list.setFilter('used', v)} placeholder="Any"
                  options={[{ value: 'yes', label: 'Has products' }, { value: 'no', label: 'Empty' }]}
                />
              }
            />
          }
          columns={columns}
          rows={list.items}
          rowKey={(c) => c.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.retry}
          errorTitle="We couldn’t load the categories."
          filtered={list.filtered}
          onClearFilters={list.clearAll}
          sort={list.sort}
          onSortChange={list.setSort}
          rowMenu={(c) => (
            <RowMenu
              label={`Actions for ${c.name}`}
              items={[
                { label: 'Edit category', icon: 'edit', onSelect: () => setEdit(c), visible: canEdit, tip: 'Change its name or description.' },
                {
                  label: 'View products', icon: 'products', href: productsHref(c), tip: 'Open the products list filtered to this category.',
                  disabled: !c.products, reason: c.products ? undefined : 'No products are in this category yet.',
                },
                {
                  label: 'Delete category', icon: 'trash', danger: true, visible: canDelete, onSelect: () => askDelete(c),
                  disabled: !!c.products && !canMove,
                  reason: c.products && !canMove ? 'Products use this category. Move them to another category first (needs a role that can edit everyone’s products).' : undefined,
                  tip: c.products ? 'Moves its products to a category you choose, then deletes it.' : 'Removes it after you confirm.',
                },
              ]}
            />
          )}
          footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="categories" />}
        />
      )}

      <CategoryDialog
        open={edit !== null}
        onClose={() => setEdit(null)}
        category={edit === 'new' ? null : edit}
        onSaved={refresh}
      />

      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={del ? `Delete “${del.name}”?` : ''}
        confirmLabel={del?.products ? 'Move products and delete' : 'Delete category'}
        busyLabel="Deleting…"
        confirmDisabled={!!del?.products && !moveTo}
        onConfirm={async () => {
          if (!del) return;
          const res = await api<{ moved: number }>(`/api/product-categories/${del.id}`, { method: 'DELETE', query: del.products ? { move_to: moveTo } : undefined });
          const target = moveTo === 'none' ? 'No category' : others.find((c) => String(c.id) === moveTo)?.name;
          toast(res.moved ? `“${del.name}” deleted · ${plural(res.moved, 'product')} moved to ${target}` : `“${del.name}” deleted`);
          refresh();
        }}
        extra={del?.products ? (
          <Select
            label={`Move its ${plural(del.products, 'product')} to`} required value={moveTo} onValueChange={setMoveTo} placeholder="Choose a category"
            options={[...others.map((c) => ({ value: String(c.id), label: c.name })), { value: 'none', label: 'No category' }]}
            hint="The products keep everything else. Customers don’t see categories."
            data-autofocus
          />
        ) : undefined}
      >
        {del?.products
          ? <>{fmtNumber(del.products)} {del.products === 1 ? 'product uses' : 'products use'} this category. Choose where {del.products === 1 ? 'it goes' : 'they go'}, then the category is deleted. This can’t be undone.</>
          : <>No products use it, so nothing else changes. This can’t be undone.</>}
      </ConfirmDialog>
    </div>
  );
}
