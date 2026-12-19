'use client';
/** X_Batches: list + inline New batch form (`?new=1&product=<id>` opens it preselected), edit / delete rules. */
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api, downloadCsv, type ListResponse } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useList } from '@/lib/useList';
import {
  Banner, Button, ConfirmDialog, DataTable, DateInput, Dialog, EmptyState, PageHeader, Pagination, RowMenu, Select, Spinner, Toolbar,
  countLine, useToast, type Column,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { NewBatchForm } from '../_data/batches-form';
import { CsvButton, Meter } from '../_data/signal-shared';
import { LABEL_TYPES, serialRange, type Batch, type BatchListExtras } from '../_data/signal-types';
import s from '../_data/signal.module.css';

export default function BatchesPage() {
  return (
    <RequirePermission module="batches">
      <Suspense fallback={<div aria-busy="true"><Spinner size="lg" label="Loading batches" /></div>}>
        <BatchesInner />
      </Suspense>
    </RequirePermission>
  );
}

function BatchesInner() {
  const { can } = useMe();
  const toast = useToast();
  const router = useRouter();
  const search = useSearchParams();
  const canCreate = can('batches', 'create');
  const list = useList<Batch>('/api/batches', { sort: 'created_at', dir: 'desc', filters: { product_id: '', key_batch_id: '', from: '', to: '' }, urlState: true });
  const canExport = can('batches', 'export');

  const wantNew = search?.get('new') === '1';
  const presetProduct = search?.get('product') || undefined;
  const [formOpen, setFormOpen] = useState(wantNew && canCreate);
  const [formKey, setFormKey] = useState(0);
  // GET /api/batches also returns next_serial (per prefix), products and key_batches for the form and filters.
  const [extras, setExtras] = useState<BatchListExtras | null>(null);
  const [extrasError, setExtrasError] = useState<string | null>(null);
  const [extrasTick, setExtrasTick] = useState(0);
  const [edit, setEdit] = useState<Batch | null>(null);
  const [del, setDel] = useState<Batch | null>(null);

  useEffect(() => { if (wantNew && canCreate) { setFormOpen(true); setFormKey((k) => k + 1); } }, [wantNew, presetProduct, canCreate]);

  useEffect(() => {
    let off = false;
    api<ListResponse<Batch> & BatchListExtras>('/api/batches', { query: { page: 1, page_size: 1 } })
      .then((r) => {
        if (off) return;
        setExtras({ next_serial: r.next_serial ?? {}, products: r.products ?? [], key_batches: r.key_batches ?? [] });
        setExtrasError(null);
      })
      .catch((e) => { if (!off) setExtrasError(messageOf(e)); });
    return () => { off = true; };
  }, [list.total, extrasTick]);
  const productOptions = (extras?.products ?? []).map((p) => ({ value: String(p.id), label: p.name }));
  const keyBatchOptions = (extras?.key_batches ?? []).map((k) => ({
    value: String(k.id), label: `${k.code} · ${LABEL_TYPES[k.label_type]?.short.toLowerCase() ?? k.label_type}`,
  }));

  const closeForm = () => {
    setFormOpen(false);
    if (wantNew) {
      // Drop only ?new and ?product; keep the list's search, filters and sort in the address bar.
      const sp = new URLSearchParams(window.location.search);
      sp.delete('new'); sp.delete('product');
      router.replace(`/dashboard/batches${sp.size ? `?${sp.toString()}` : ''}`);
    }
  };

  // Server CSV (every serial, with UID once encoded); the export is written to the audit trail.
  const downloadSerials = async (b: Batch) => {
    try {
      await downloadCsv(`/api/batches/${b.id}/serials`, {}, `batch-${b.code}-serials.csv`);
      toast(`Serial list for ${b.code} downloaded. The export itself is logged`);
    } catch (e) { toast(messageOf(e)); }
  };

  const columns: Column<Batch>[] = [
    { key: 'code', header: 'Batch', sortable: true, nowrap: true, help: 'Your code for this production run; shown on the Genuine page after a tap.', render: (b) => <span className={s.strong}>{b.code}</span> },
    { key: 'product_name', header: 'Product', sortable: true, render: (b) => <span className={s.cellWrap}>{b.product_name}</span> },
    { key: 'key_batch_code', header: 'Key batch', sortable: true, help: 'The set of secret keys the tags are signed with, and the label type (plain or tamper seal).', render: (b) => (
      // Code on top, label type under it in small type: two short lines instead of one phrase wrapping over three.
      <span className={s.twoLine}>
        <span className="nowrap">{b.key_batch_code}</span>
        {b.label_type ? <span className="nowrap">{LABEL_TYPES[b.label_type]?.short.toLowerCase() ?? b.label_type}</span> : null}
      </span>
    ) },
    { key: 'serials', header: 'Serials', sortable: true, help: 'First and last serial in this batch; each tag gets the next number in the range.', render: (b) => <span className="num">{serialRange(b)}</span> },
    { key: 'encoded', header: 'Encoded', sortable: true, nowrap: true, help: 'Tags written at the Encoding Station so far, out of the batch quantity.', render: (b) => <Meter value={b.encoded} max={b.quantity} label={`${fmtNumber(b.encoded)}/${fmtNumber(b.quantity)}`} /> },
    { key: 'made_on', header: 'Made on', sortable: true, nowrap: true, render: (b) => fmtDate(b.made_on) },
  ];

  const firstRun = !list.loading && !list.error && !list.filtered && list.total === 0;

  return (
    <div className={s.page}>
      <PageHeader
        title="Batches"
        description="One production run of one product. Each tag gets the next serial."
        actions={canCreate ? (
          <Button
            variant={formOpen ? 'secondary' : 'primary'}
            icon="plus"
            aria-expanded={formOpen}
            data-tip={formOpen ? undefined : 'Reserve the next serials for a product run, ready to be encoded at the Encoding Station.'}
            onClick={() => { if (formOpen) closeForm(); else { setFormOpen(true); setFormKey((k) => k + 1); } }}
          >
            New batch
          </Button>
        ) : null}
      />

      {formOpen && canCreate ? (
        <NewBatchForm
          key={formKey}
          nextSerial={extras?.next_serial ?? null}
          products={extras?.products ?? null}
          keyBatches={extras?.key_batches ?? null}
          loadError={extrasError}
          initialProductId={presetProduct}
          onCancel={closeForm}
          onCreated={() => { closeForm(); list.reload(); setExtrasTick((t) => t + 1); }}
        />
      ) : null}

      {firstRun && !formOpen ? (
        <section className="card">
          <EmptyState
            title="No batches yet"
            action={canCreate ? <Button variant="primary" icon="plus" onClick={() => { setFormOpen(true); setFormKey((k) => k + 1); }}>New batch</Button> : undefined}
          >
            A batch is one production run of one product. Make one, and iinovon encodes its tags at the station.
          </EmptyState>
        </section>
      ) : firstRun ? null : (
        <DataTable<Batch>
          caption="Batches"
          toolbar={
            <Toolbar
              search={{ value: list.q, onChange: list.setQ, placeholder: 'Batch code, product or serial' }}
              activeCount={list.activeCount}
              defaultOpen={list.activeCount > 0}
              onClearAll={list.clearAll}
              count={list.loading && !list.items.length ? null : countLine(list.total, list.allTotal, list.filtered, ['batch', 'batches'])}
              actions={can('batches', 'export') ? <CsvButton path="/api/batches" query={list.query} fallbackName="batches.csv" tip="Downloads the batches matching your search and filters; the export is recorded in the audit log." /> : null}
              filters={
                <>
                  <Select label="Product" value={list.filters.product_id} onValueChange={(v) => list.setFilter('product_id', v)} placeholder="Any" options={productOptions} />
                  <Select label="Key batch" tip="Show only batches signed with this set of keys." value={list.filters.key_batch_id} onValueChange={(v) => list.setFilter('key_batch_id', v)} placeholder="Any" options={keyBatchOptions} />
                  <DateInput label="Made on, from" value={list.filters.from} onValueChange={(v) => list.setFilter('from', v)} />
                  <DateInput label="Made on, to" value={list.filters.to} onValueChange={(v) => list.setFilter('to', v)} />
                </>
              }
            />
          }
          columns={columns}
          rows={list.items}
          rowKey={(b) => b.id}
          loading={list.loading}
          error={list.error}
          onRetry={list.retry}
          errorTitle="We couldn’t load batches."
          filtered={list.filtered}
          onClearFilters={list.clearAll}
          sort={list.sort}
          onSortChange={list.setSort}
          rowMenu={(b) => (
            <RowMenu
              label={`Actions for batch ${b.code}`}
              items={[
                { label: 'Download serials CSV', icon: 'download', onSelect: () => void downloadSerials(b), visible: canExport, tip: 'CSV of every serial in this batch, with its tag UID and status once encoded. The export is logged.' },
                { label: 'View tags', icon: 'tags', href: `/dashboard/tags?batch_id=${b.id}`, tip: 'Opens Tags filtered to this batch.', visible: can('tags') && b.encoded > 0 },
                { label: 'View scans', icon: 'scans', href: `/dashboard/scans?batch_id=${b.id}`, tip: 'Opens Scans filtered to this batch.', visible: can('scans') && b.encoded > 0 },
                { label: 'Edit batch', icon: 'edit', onSelect: () => setEdit(b), visible: can('batches', 'edit'), tip: 'Change its made-on date, or its product while no tags are encoded.' },
                {
                  label: 'Delete batch', icon: 'trash', danger: true, visible: can('batches', 'delete'), tip: 'Removes it after you confirm. Only batches with no encoded tags can be deleted.',
                  disabled: b.encoded > 0,
                  reason: b.encoded > 0 ? `${fmtNumber(b.encoded)} of ${fmtNumber(b.quantity)} tags are already encoded, so this batch stays.` : undefined,
                  onSelect: () => setDel(b),
                },
              ]}
            />
          )}
          footer={<Pagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} noun="batches" />}
        />
      )}

      <EditBatchDialog
        batch={edit}
        products={productOptions}
        onClose={() => setEdit(null)}
        onSaved={(code) => { setEdit(null); toast(`Batch ${code} saved`); list.reload(); }}
      />

      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={del ? `Delete batch ${del.code}?` : ''}
        confirmLabel="Delete batch"
        busyLabel="Deleting…"
        onConfirm={async () => {
          if (!del) return;
          await api(`/api/batches/${del.id}`, { method: 'DELETE' });
          toast(`Batch ${del.code} deleted`);
          list.reload();
          setExtrasTick((t) => t + 1);
        }}
      >
        {del ? `None of its ${fmtNumber(del.quantity)} tags are encoded yet, so nothing in the field changes. Its serials become free for the next batch. This can’t be undone.` : null}
      </ConfirmDialog>
    </div>
  );
}

function EditBatchDialog({ batch, products, onClose, onSaved }: {
  batch: Batch | null;
  products: Array<{ value: string; label: string }>;
  onClose: () => void;
  onSaved: (code: string) => void;
}) {
  const [productId, setProductId] = useState('');
  const [madeOn, setMadeOn] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!batch) return;
    setProductId(String(batch.product_id));
    setMadeOn(String(batch.made_on || '').slice(0, 10));
    setErr(null); setBanner(null); setSaving(false);
  }, [batch]);
  if (!batch) return null;
  const locked = batch.encoded > 0;
  // Make sure the current product is selectable even if the list didn't load.
  const opts = products.some((p) => p.value === String(batch.product_id)) ? products : [{ value: String(batch.product_id), label: batch.product_name }, ...products];

  const save = async () => {
    if (!madeOn) { setErr('Choose a date'); requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-edit-date]')?.focus()); return; }
    setErr(null); setBanner(null); setSaving(true);
    try {
      await api(`/api/batches/${batch.id}`, { method: 'PATCH', body: locked ? { made_on: madeOn } : { product_id: Number(productId), made_on: madeOn } });
      onSaved(batch.code);
    } catch (e) {
      setSaving(false);
      setBanner(messageOf(e));
    }
  };

  return (
    <Dialog
      open
      onClose={saving ? () => {} : onClose}
      title={`Edit batch ${batch.code}`}
      description={locked
        ? 'Tags are already encoded, so only the date can change. Product and serials are fixed in the tags.'
        : 'Nothing is encoded yet. To change the quantity, delete the batch and create it again.'}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} loading={saving} loadingText="Saving…">Save batch</Button>
        </>
      }
    >
      <div className={s.dialogFields}>
        {banner ? <Banner tone="danger">{banner}</Banner> : null}
        {!locked ? <Select label="Product" value={productId} onValueChange={setProductId} options={opts} /> : null}
        <DateInput label="Made on" tip="The production date for your records; it can change even after tags are encoded." value={madeOn} onValueChange={(v) => { setMadeOn(v); if (v) setErr(null); }} error={err} data-edit-date="" />
      </div>
    </Dialog>
  );
}
