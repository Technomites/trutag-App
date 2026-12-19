# TRUTAG web UI guide (for page builders)

One Next.js 16 app: console `/console/...`, client dashboard `/dashboard/...` (+ `/login`), customer pages `/t`, `/r`, `/help` ...
Live reference of every component and state: **http://localhost:3100/dashboard/design-system** (works without the API).

Rules: plain CSS with token variables only (`src/app/tokens.css` + derived tokens at the top of `globals.css`); no colours or sizes
in code. One primary button per view. Exact copy from `design/docs/06`. Every list/form has loading, empty, no-results, error, success.

## Imports

```ts
import { Button, DataTable, ... } from '@/ui';                 // components (all client components)
import { ConsoleShell, useConsoleMe } from '@/ui/shells/ConsoleShell';
import { DashboardShell, useMe, RequirePermission } from '@/ui/shells/DashboardShell';
import { PublicShell, onColorFor } from '@/ui/shells/PublicShell';
import { AuthFlow, AuthLayout } from '@/ui/auth/AuthFlow';      // AuthLayout = split sign-in layout for /forgot, /reset, /invite pages
import { api, downloadCsv, ApiError, isApiError, safeNext, type ListResponse } from '@/lib/api';
import { useList } from '@/lib/useList';
import { useValidation, focusFirstInvalid, messageOf, isEmail, MSG } from '@/lib/forms';
import { fmtDateTime, fmtDate, fmtTime, fmtNumber, relative, isoDay, plural, initials } from '@/lib/format';
import { PASSWORD_RULES, checkPassword, passwordOk, PASSWORD_MESSAGES, generateTempPassword } from '@/lib/password';
import { MODULE_LABELS, type ClientMe, type ConsoleMe, type Module, type Action } from '@/lib/types';
```

## Layouts (already wired)

- `src/app/console/(app)/layout.tsx` → `ConsoleShell` (loads `/console/api/me`; children render only once it loads, so `useConsoleMe().me` is always set).
- `src/app/dashboard/layout.tsx` → `DashboardShell` (loads `/api/me`). `const { me, can, reload, setOpenAlerts, signOut } = useMe()`.
  Nav items the role can't `view` are hidden. Wrap **every dashboard page** in `<RequirePermission module="products">` (shows No access + POSTs `/api/no-access`).
  Hide buttons the role lacks: `{can('products', 'create') && <ButtonLink ...>}`.
- Customer pages: wrap in `<PublicShell brand={color ? { color, onColor: onColorFor(color) } : null}>` (390 px column + trust footer; `header` prop replaces the top bar).
- Page content: start with `<PageHeader title description back? actions? />`. Content width is the full main column; forms use `className="form"` (max 560).

## lib

| API | Notes |
|---|---|
| `api<T>(path, { method, body, query, signal, redirectOn401 })` | Same-origin JSON, always sends `X-Requested-With: trutag`. Throws `ApiError {status, code, message, field?, extra}` (`extra` = other keys, e.g. `tries_left`, `locked_until`). Network failure → `code:'network'`. 401 `session_expired`/`unauthenticated` (and 403 `change_password`) on console/dashboard pages → redirects to `/console/login` or `/login` with `?next=` (+`expired=1`) and never settles. |
| `downloadCsv(path, query)` | Fetches `?format=csv` (drops page/page_size) and saves with the server filename. Wrap in try/catch → toast `messageOf(e)`. |
| `useList<T>(path, { pageSize, sort, dir, filters, params })` | List state + fetch: `items,total,loading,error,retry,reload,q,setQ (debounced),filters,setFilter,clearAll,activeCount,filtered,sort,setSort,page,setPage,pageSize,allTotal,query`. |
| `useValidation(values, validate)` | `errors`, `submit()` → bool (shows errors, focuses first invalid), `serverError(err)` → bool (puts `err.field` message under the field), `reset()`. Errors become live after the first submit. Keep `validate` stable (`useCallback` or module-level). |
| format | `fmtDateTime` "16 Dec 2026, 14:59", `fmtDate` "16 Dec 2026", `fmtTime` "15:40:12" (`{seconds:false}` → "15:40"), `fmtNumber` "12,345", `relative` "3 min ago", `isoDay` "2026-12-16" (Pakistan day, for `from`/`to`). All Asia/Karachi, "—" for null. |
| password | Rules = server (`12+`, upper, lower, number, symbol). `generateTempPassword()` always passes. |

## Components (`@/ui`)

| Component | Key props |
|---|---|
| `Button` | `variant: primary\|secondary\|danger\|text` (default secondary), `size: md\|lg`, `block`, `loading`, `loadingText` ("Saving…"), `icon`, `iconEnd`, `type` |
| `ButtonLink` | same look as Button for navigation: `href`, `variant`, `icon` |
| `IconButton` | `icon`, `label` (required aria-label), `ghost` |
| `Icon` | `name` (see `ICON_NAMES`), `size`, `label?` |
| `Logo`, `Spinner`, `Avatar name`, `Badge label`, `Skeleton width height` | |
| `TextInput` | `label`, `hint`, `error`, `optional`, `labelAction`, `size`, `onValueChange(v)` + all input attrs |
| `Textarea`, `DateInput`, `Select` (`options:[{value,label}]`, `placeholder` = empty first option) | same field props |
| `PasswordInput` | eye toggle; `showRules` = live checklist + `new-password` |
| `CodeInput` | `value` digits only, `onValueChange(digits)`; shows "000 000", accepts "123 456" paste |
| `Checkbox` | `label`, `description`, `checked`, `onCheckedChange`, `indeterminate`, `error`, `switch` |
| `RadioCards` | `legend`, `name`, `value`, `onValueChange`, `options:[{value,title,description,disabled}]` |
| `ColorInput` | `label`, `value` "#66B846", `onValueChange` (invalid hex shows error, keeps old value) |
| `LogoUpload` | `value` data URL \| null, `onValueChange` (PNG/SVG/JPG ≤512 KB; null = "Use iinovon logo") |
| `SearchInput` | `value`, `onValueChange`, `placeholder` (say what it searches), `label` |
| `Segmented` | `label`, `value`, `onValueChange`, `options` (e.g. 7/30/90 days) |
| `Field` | low-level: `<Field label error hint>{(p) => <input {...p} />}</Field>` |
| `Toolbar` | `search`, `filters` (controls for the panel), `activeCount`, `onClearAll`, `count` (use `countLine(total, allTotal, filtered)`), `actions` |
| `DataTable<T>` | `columns:[{key,header,render?,sortable?,sortKey?,align?,nowrap?,width?}]`, `rows`, `rowKey`, `caption`, `toolbar`, `footer`, `loading`, `error`, `errorTitle`, `onRetry`, `empty`, `filtered`, `onClearFilters`, `sort`, `onSortChange`, `selectable`, `selected`, `onSelectedChange`, `bulkActions`, `rowLabel`, `rowMenu`, `rowHref`, `onRowClick`, `maxHeight` |
| `Pagination` | `page`, `pageSize`, `total`, `onPageChange` |
| `RowMenu` | `label` ("Actions for Sana Malik"), `items:[{label,onSelect?,href?,icon?,danger?,disabled?,reason?,visible?}]` — danger moved last; disabled items stay focusable and show `reason` |
| `Menu` | generic: `items`, `heading`, `trigger={(p) => <Button {...p}>…</Button>}` |
| `StatusPill` | `status` (active, invited, suspended, locked, deactivated, inactive, open, checked, revoked, created, deleted, blocked, genuine, not_genuine, link_used, void, encoded, ...), or `tone` + children |
| `KpiCard` | `label`, `sub`, `value`, `tone` (danger/green/warning), children (e.g. bar). Put in `<div className="kpi-grid">` |
| `Card` | `title?`, `action?`, `flush` (no body padding) |
| `KeyValue` | `items={[['Role','Admin'], ...]}` |
| `EmptyState` / `NoResults` / `ErrorState` / `NoAccess` | `title`, children (one sentence), `action`; ErrorState `onRetry` |
| `Banner` | `tone: info\|success\|warning\|danger`, `title` (bold lead), children, `actions` |
| `useToast()` | `toast('Product saved')`, `toast('2 alerts marked as checked', { action: { label: 'Undo', onClick } })` |
| `Dialog` | `open`, `onClose`, `title`, `description`, children, `footer`, `wide`; put `data-autofocus` on the first field |
| `ConfirmDialog` | `title` (a question), children (consequence), `confirmLabel` (names the action), `busyLabel`, `onConfirm` (async; closes on success, shows the error message on failure), `danger` (default true) |
| `TypedConfirmDialog` | + `expected` (text to type, e.g. client name) |
| `Drawer` | `open`, `onClose`, `title`, `description`, children |
| `PageHeader` | `title`, `description`, `back:{href,label}`, `actions`, `eyebrow` |
| `Tabs` / `TabPanel` | `items:[{id,label,href?}]` (with href → link tabs + aria-current), `value`, `onValueChange` |
| `WizardSteps` | `steps:[{id,label,optional}]`, `current`, `done?`, `onStepClick` |
| `ThemeToggle` | |
| `useUnsavedChanges(dirty)` + `SaveBar` | browser + in-app link guard; `confirmLeave()` for `router.push`; SaveBar `dirty, saving, onSave, onDiscard, saveLabel, note, submit` |

Utility classes (globals.css): `stack stack-sm stack-lg row row-between grow card card-flush form form-grid form-actions kpi-grid grid-2 muted green danger warning caption label body-lg overline nowrap visually-hidden link-button`.

## List page pattern (complete example)

```tsx
'use client';
import { useState } from 'react';
import { downloadCsv } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { messageOf } from '@/lib/forms';
import { useList } from '@/lib/useList';
import {
  Button, ButtonLink, ConfirmDialog, DataTable, EmptyState, PageHeader, Pagination, RowMenu, Select, StatusPill, Toolbar,
  countLine, useToast, type Column,
} from '@/ui';
import { api } from '@/lib/api';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import Link from 'next/link';

interface Product { id: number; name: string; sku: string; category: string | null; tags: number; created_at: string }

export default function ProductsPage() {
  return <RequirePermission module="products"><Products /></RequirePermission>;
}

function Products() {
  const { can } = useMe();
  const toast = useToast();
  const list = useList<Product>('/api/products', { sort: 'created_at', dir: 'desc', filters: { category: '' } });
  const [del, setDel] = useState<Product | null>(null);
  const [exporting, setExporting] = useState(false);

  const columns: Column<Product>[] = [
    { key: 'name', header: 'Product', sortable: true, render: (p) => <Link href={`/dashboard/products/${p.id}`}>{p.name}</Link> },
    { key: 'sku', header: 'SKU', sortable: true },
    { key: 'tags', header: 'Tags', align: 'right', sortable: true },
    { key: 'created_at', header: 'Added', sortable: true, nowrap: true, render: (p) => fmtDateTime(p.created_at) },
  ];

  const exportCsv = async () => {
    setExporting(true);
    try { await downloadCsv('/api/products', list.query); } catch (e) { toast(messageOf(e)); } finally { setExporting(false); }
  };

  return (
    <>
      <PageHeader
        title="Products"
        description="Everything you put a TRUTAG tag on."
        actions={can('products', 'create') ? <ButtonLink variant="primary" icon="plus" href="/dashboard/products/new">New product</ButtonLink> : null}
      />
      <DataTable
        caption="Products"
        columns={columns}
        rows={list.items}
        rowKey={(p) => p.id}
        rowHref={(p) => `/dashboard/products/${p.id}`}
        loading={list.loading}
        error={list.error}
        errorTitle="We couldn’t load products."
        onRetry={list.retry}
        filtered={list.filtered}
        onClearFilters={list.clearAll}
        sort={list.sort}
        onSortChange={list.setSort}
        empty={<EmptyState title="No products yet" action={can('products', 'create') ? <ButtonLink variant="primary" href="/dashboard/products/new">Add your first product</ButtonLink> : undefined}>Add a product, then make a batch of tags for it.</EmptyState>}
        rowMenu={(p) => (
          <RowMenu label={`Actions for ${p.name}`} items={[
            { label: 'Edit', href: `/dashboard/products/${p.id}`, visible: can('products', 'edit') },
            { label: 'Delete', danger: true, visible: can('products', 'delete'), disabled: p.tags > 0, reason: p.tags > 0 ? 'It has tags.' : undefined, onSelect: () => setDel(p) },
          ]} />
        )}
        toolbar={
          <Toolbar
            search={{ value: list.q, onChange: list.setQ, placeholder: 'Name or SKU' }}
            filters={<Select label="Category" placeholder="All categories" value={list.filters.category} onValueChange={(v) => list.setFilter('category', v)} options={[{ value: 'shoes', label: 'Shoes' }]} />}
            activeCount={list.activeCount}
            onClearAll={list.clearAll}
            count={list.loading && !list.items.length ? undefined : countLine(list.total, list.allTotal, list.filtered)}
            actions={can('products', 'export') ? <Button icon="download" onClick={exportCsv} loading={exporting} loadingText="Exporting…">Export CSV</Button> : null}
          />
        }
        footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} />}
      />
      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={`Delete ${del?.name}?`}
        confirmLabel="Delete product"
        busyLabel="Deleting…"
        onConfirm={async () => { await api(`/api/products/${del!.id}`, { method: 'DELETE' }); toast('Product deleted'); list.reload(); }}
      >
        It disappears from your product list. This can’t be undone.
      </ConfirmDialog>
    </>
  );
}
```

## Form page pattern

Validate on submit, then live; focus first invalid; server `field` errors under the field; other errors in a Banner; success = toast + navigate.

```tsx
'use client';
import { useCallback, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, type ItemResponse } from '@/lib/api';
import { messageOf, useValidation } from '@/lib/forms';
import { Banner, Button, ButtonLink, PageHeader, TextInput, useToast, useUnsavedChanges } from '@/ui';

const EMPTY = { name: '', sku: '' };
type Values = typeof EMPTY;
const validate = (v: Values) => ({
  name: !v.name.trim() ? 'Enter the product name' : v.name.length > 80 ? 'Use 80 characters or fewer' : undefined,
  sku: !v.sku.trim() ? 'Enter the SKU' : undefined,
});

export function ProductForm() {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const v = useValidation(values, validate);
  const dirty = values.name !== '' || values.sku !== '';
  useUnsavedChanges(dirty && !saving);
  const set = useCallback((k: keyof Values) => (x: string) => setValues((s) => ({ ...s, [k]: x })), []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    if (!v.submit()) return;
    setSaving(true);
    try {
      const { item } = await api<ItemResponse<{ id: number }>>('/api/products', { method: 'POST', body: values });
      toast('Product saved', { action: { label: 'Make a batch', onClick: () => router.push(`/dashboard/batches/new?product=${item.id}`) } });
      router.push(`/dashboard/products/${item.id}`);
    } catch (err) {
      if (!v.serverError(err)) setBanner(messageOf(err)); // e.g. 409 field "sku" → "Another product already uses this SKU"
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader back={{ href: '/dashboard/products', label: 'Products' }} title="New product" />
      <form className="form" onSubmit={onSubmit} noValidate>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        <TextInput label="Product name" value={values.name} onValueChange={set('name')} error={v.errors.name} maxLength={80} />
        <TextInput label="SKU" value={values.sku} onValueChange={set('sku')} error={v.errors.sku} />
        <div className="form-actions">
          <Button type="submit" variant="primary" loading={saving} loadingText="Saving…">Save product</Button>
          <ButtonLink href="/dashboard/products">Cancel</ButtonLink>
        </div>
      </form>
    </>
  );
}
```

## Dialogs, toasts, permissions, formatting — short rules

- Destructive actions → `ConfirmDialog` (title is a question, one sentence, danger button names the action). Deleting a client → `TypedConfirmDialog expected={client.name}`.
- After a write: `toast('…saved')` (2.6 s) or with an action (6 s). One at a time.
- Hide actions the role lacks (`can(module, action)`), don't just disable. The server enforces anyway; a 403 `no_access` shows as an error message.
- Dates: always `fmtDateTime`/`fmtDate`/`fmtTime`, never `toLocaleString`. Counts: `fmtNumber`. Times in big tables (Live taps): `fmtTime`.
- Session handling is automatic (api() redirects). Sign out: `useMe().signOut()` / `useConsoleMe().signOut()`.
- Theme: `ThemeToggle` is already in the shells; don't add another.
- Sign-in-type pages (forgot, reset, invitation): use `<AuthLayout>` for the split look. After an invitation sets the password (`next: setup_2fa`), render `<AuthFlow realm="client" apiBase="/api" invitation title="…" homePath="/dashboard/overview" />` to continue with two-factor + recovery codes ("Step 2 of 3").
