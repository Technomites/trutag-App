'use client';
/** X_TagDetail: UID, batch, product, taps with counter + result, warranty, Mark tag void. */
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, downloadCsv, isApiError, type ApiError } from '@/lib/api';
import { messageOf } from '@/lib/forms';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import {
  Banner, Button, ButtonLink, ConfirmDialog, DataTable, EmptyState, ErrorState, PageHeader, Skeleton, StatusPill, Tip, useToast, type Column,
} from '@/ui';
import { RequirePermission, useMe } from '@/ui/shells/DashboardShell';
import { ResultPill } from '../../_data/signal-shared';
import { tapReasonLabel, unwrapItem, unwrapItems, type Scan, type Tag, type Warranty } from '../../_data/signal-types';
import s from '../../_data/signal.module.css';

export default function TagDetailPage() {
  return (
    <RequirePermission module="tags">
      <TagDetail />
    </RequirePermission>
  );
}

function TagDetail() {
  const { can } = useMe();
  const toast = useToast();
  const params = useParams<{ serial: string }>();
  const serial = decodeURIComponent(String(params?.serial ?? ''));
  const [tag, setTag] = useState<Tag | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [taps, setTaps] = useState<Scan[] | null>(null);
  const [tapsError, setTapsError] = useState<ApiError | null>(null);
  const [askVoid, setAskVoid] = useState(false);

  const loadTag = useCallback(async () => {
    setError(null);
    try { setTag(unwrapItem<Tag>(await api(`/api/tags/${encodeURIComponent(serial)}`))); }
    catch (e) { setError(e as ApiError); }
  }, [serial]);
  const loadTaps = useCallback(async () => {
    setTapsError(null);
    setTaps(null);
    try { setTaps(unwrapItems<Scan>(await api(`/api/tags/${encodeURIComponent(serial)}/taps`, { query: { page: 1, page_size: 200, sort: 'at', dir: 'desc' } }))); }
    catch (e) { setTapsError(e as ApiError); }
  }, [serial]);
  useEffect(() => { void loadTag(); void loadTaps(); }, [loadTag, loadTaps]);

  const back = { href: '/dashboard/tags', label: 'Tags' };

  if (error) {
    if (isApiError(error) && error.status === 404) {
      return (
        <div className={s.page}>
          <PageHeader back={back} title="Tag not found" />
          <section className="card">
            <EmptyState title={`We couldn’t find tag ${serial}`} icon="search" action={<ButtonLink href="/dashboard/tags" variant="primary">Back to tags</ButtonLink>}>
              Check the serial, or search for it in the Tags list.
            </EmptyState>
          </section>
        </div>
      );
    }
    return (
      <div className={s.page}>
        <PageHeader back={back} title={serial} />
        <ErrorState title="We couldn’t load this tag." onRetry={() => void loadTag()}>{error.message}</ErrorState>
      </div>
    );
  }

  const isVoid = tag?.status === 'void';
  // Server CSV: every tap on this tag, and the export is written to the audit trail.
  const downloadHistory = async () => {
    try {
      await downloadCsv(`/api/tags/${encodeURIComponent(serial)}/taps`, { sort: 'at', dir: 'desc' }, `taps-${serial}.csv`);
      toast('Tap history downloaded. The export itself is logged');
    } catch (e) { toast(messageOf(e)); }
  };

  const columns: Column<Scan>[] = [
    { key: 'at', header: 'Time', nowrap: true, help: 'When the tap happened, in Pakistan time.', render: (t) => fmtDateTime(t.at) },
    { key: 'counter', header: 'Counter', align: 'right', help: 'The tag counts its own taps; a genuine tap must show a higher number than the last one.', render: (t) => <span className="num">{t.counter ?? '—'}</span> },
    { key: 'result', header: 'Result', nowrap: true, help: 'Whether the tag’s secret-key signature checked out on this tap.', render: (t) => <ResultPill result={t.result} /> },
    { key: 'where', header: 'Where', help: 'Rough city and country of the phone that tapped, if it could be worked out.', render: (t) => [t.city, t.country].filter(Boolean).join(', ') || <span className={s.mutedText}>Unknown</span> },
    { key: 'page', header: 'Page shown', help: 'What the customer’s phone showed for this tap.', render: (t) => <span className={s.mutedText}>{t.page_shown || (t.result === 'genuine' ? 'Shown once, then neutral' : t.reason && tapReasonLabel(t.reason)) || '—'}</span> },
  ];

  const canExport = can('tags', 'export');
  const canVoid = can('tags', 'edit');
  const actions = tag && (canExport || canVoid) ? (
    <>
      {canExport ? (
        <Button
          icon="download"
          aria-disabled={!taps || undefined}
          data-tip={!taps ? 'Taps are still loading.' : 'CSV of every tap on this tag with counter, result and place. The export is logged.'}
          onClick={() => { if (taps) void downloadHistory(); }}
        >
          Download tap history
        </Button>
      ) : null}
      {canVoid ? (
        <Button
          variant="danger"
          icon="close"
          aria-disabled={isVoid || undefined}
          data-tip={isVoid ? 'This tag is already void.' : 'Stops this tag showing Genuine, e.g. if it was lost, damaged or stolen. Can’t be undone.'}
          onClick={() => { if (!isVoid) setAskVoid(true); }}
        >
          Mark tag void…
        </Button>
      ) : null}
    </>
  ) : null;

  return (
    <div className={s.page}>
      <PageHeader
        back={back}
        title={<span className={s.serialTitle}>{serial}</span>}
        description={tag ? (
          <span className={s.tagSub}>
            {can('products') ? <Link href={`/dashboard/products/${tag.product_id}`}>{tag.product_name}</Link> : tag.product_name} <StatusPill status={tag.status} />
          </span>
        ) : <Skeleton width={200} />}
        actions={actions}
      />

      <dl className={s.facts} aria-busy={!tag || undefined}>
        {([
          ['UID', tag ? <span className={s.mono}>{tag.uid || '—'}</span> : null],
          ['Batch', tag ? <Link href={`/dashboard/tags?batch_id=${tag.batch_id}`} data-tip="Show every tag in this batch.">{tag.batch_code}</Link> : null],
          ['Encoded', tag ? fmtDateTime(tag.encoded_at) : null],
          ['Taps', tag ? fmtNumber(tag.taps) : null],
          ['First tap', tag ? (tag.first_tap_at ? fmtDateTime(tag.first_tap_at) : 'Not tapped yet') : null],
          ['Warranty', tag ? (tag.warranty ? 'Registered' : 'Not registered') : null],
        ] as Array<[string, ReactNode]>).map(([k, v]) => (
          <div key={k}><dt>{FACT_TIPS[k] ? <Tip tip={FACT_TIPS[k]}>{k}</Tip> : k}</dt><dd>{tag ? v : <Skeleton width="70%" />}</dd></div>
        ))}
      </dl>

      {isVoid ? (
        <Banner tone="warning">
          This tag was marked void{tag?.voided_at ? ` on ${fmtDateTime(tag.voided_at)}` : ''}. Customers who tap it no longer see Genuine.
        </Banner>
      ) : null}

      {tag?.warranty ? <WarrantyCard w={tag.warranty} /> : null}

      <section aria-labelledby="taps-title" className="stack">
        <h2 id="taps-title" className={s.h2}>Taps on this tag</h2>
        <DataTable<Scan>
          caption={`Taps on tag ${serial}`}
          columns={columns}
          rows={taps ?? []}
          rowKey={(t) => t.id}
          loading={taps === null && !tapsError}
          error={tapsError}
          onRetry={() => void loadTaps()}
          errorTitle="We couldn’t load the taps on this tag."
          maxHeight="none"
          skeletonRows={4}
          empty={<EmptyState title="No taps yet" icon="scans" as="h3">When a customer taps this tag, each tap shows here with its counter and result.</EmptyState>}
        />
      </section>

      <ConfirmDialog
        open={askVoid}
        onClose={() => setAskVoid(false)}
        title={`Mark tag ${serial} void?`}
        confirmLabel="Mark void"
        busyLabel="Marking…"
        onConfirm={async () => {
          await api(`/api/tags/${encodeURIComponent(serial)}/void`, { method: 'POST', body: {} });
          toast(`Tag ${serial} marked void`);
          await loadTag();
        }}
      >
        Customers who tap this tag will no longer see Genuine. This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}

const FACT_TIPS: Record<string, string> = {
  UID: 'The chip’s unique hardware ID, recorded when the tag was encoded.',
  Encoded: 'When iinovon wrote this tag at the Encoding Station. Pakistan time.',
  Taps: 'How many times this tag has been tapped, all time.',
  'First tap': 'When the tag was first tapped, often when a customer first checked it.',
};

function WarrantyCard({ w }: { w: Warranty }) {
  const items: Array<[string, string | null | undefined]> = [
    ['Name', w.name],
    ['Mobile', w.mobile],
    ['City', w.city],
    ['Bought on', w.bought_on ? fmtDate(w.bought_on) : null],
    ['Shop', w.shop],
    ['Registered', w.registered_at || w.created_at ? fmtDateTime(w.registered_at || w.created_at) : null],
  ];
  return (
    <section className="card stack" aria-labelledby="warranty-title">
      <h2 id="warranty-title" className={s.h2}>Warranty</h2>
      <dl className={s.warrantyGrid}>
        {items.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </section>
  );
}
