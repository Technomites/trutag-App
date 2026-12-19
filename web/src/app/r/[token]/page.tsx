'use client';

// X_Verify_Genuine / X_Verify_NotGenuine / X_Verify_Reused, and X_Verify_TapAgain when the link is reopened.
//
// Once-only: the API returns the result for a view token exactly once (later calls: 410). We fetch it once,
// keep the payload in sessionStorage, and only re-show that copy when the customer comes Back from Help /
// Warranty / Report inside the app (`?back=1`, removed from the URL right away). A reload or a shared link
// asks the API again, gets 410 and shows the neutral Tap again content.

import { use, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PublicShell } from '@/ui/shells/PublicShell';
import { Logo, Skeleton } from '@/ui';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { usePageTitle } from '@/lib/usePageTitle';
import { fetchResultOnce, readStored, type ResultPayload } from '../../(public)/_components/result-store';
import { isToken, withFrom } from '../../(public)/_components/token';
import { ResultHead, TapAgainContent, TrustFooter, brandStyle, cx, styles as s } from '../../(public)/_components/parts';

type View = { kind: 'loading' } | { kind: 'ok'; payload: ResultPayload } | { kind: 'tap_again' } | { kind: 'error' };

export default function ResultPage({
  params, searchParams,
}: { params: Promise<{ token: string }>; searchParams: Promise<{ back?: string | string[] }> }) {
  const { token: rawToken } = use(params);
  const { back } = use(searchParams);
  const token = safeDecode(rawToken);
  const [view, setView] = useState<View>({ kind: 'loading' });
  // Bumped by "Try again" after a check that could not finish (the link was not used up).
  const [attempt, setAttempt] = useState(0);
  // Read the Back flag once: removing it from the URL below must not re-run the effect (that would hit the API → 410).
  const fromBack = useRef(back === '1');

  useEffect(() => {
    let alive = true;
    const clean = `/r/${encodeURIComponent(token)}`;
    if (!isToken(token)) { setView({ kind: 'tap_again' }); return; }

    if (fromBack.current) {
      const stored = readStored(token);
      // Drop ?back=1 so a reload asks the API again (and shows Tap again).
      window.history.replaceState(window.history.state, '', clean);
      if (stored) { setView({ kind: 'ok', payload: stored }); return; }
    }

    fetchResultOnce(token).then((out) => {
      if (!alive) return;
      if (window.location.pathname + window.location.search !== clean) window.history.replaceState(window.history.state, '', clean);
      setView(out.kind === 'ok' ? { kind: 'ok', payload: out.payload } : out);
    });
    return () => { alive = false; };
  }, [token, attempt]);

  // Tab title follows the outcome once it is known (the layout's "Your result" shows while checking).
  usePageTitle(view.kind === 'loading' ? null : view.kind !== 'ok' ? 'Tap again'
    : view.payload.result === 'genuine' ? 'Genuine' : view.payload.result === 'not_genuine' ? 'Not genuine' : 'Link already used');

  if (view.kind === 'loading') return <Loading />;
  if (view.kind !== 'ok') {
    return (
      <PublicShell hideTrust>
        <TapAgainContent
          error={view.kind === 'error'}
          retry={(
            <button type="button" className={cx(s.action, s.actionInk)} onClick={() => { setView({ kind: 'loading' }); setAttempt((a) => a + 1); }}>
              Try again
            </button>
          )}
        />
        <TrustFooter showHelp={false} />
      </PublicShell>
    );
  }
  const p = view.payload;
  if (p.result === 'genuine') return <Genuine p={p} token={token} />;
  if (p.result === 'not_genuine') return <NotGenuine p={p} token={token} />;
  return <Reused token={token} />;
}

/** Route params can hold a stray '%'; decoding must not throw. */
function safeDecode(v: string): string {
  try { return decodeURIComponent(v); } catch { return v; }
}

function Loading() {
  return (
    <PublicShell hideTrust>
      <div className={s.page} aria-busy="true">
        <p className="visually-hidden" role="status">Checking this tag…</p>
        <div className={s.skeletonHead} />
        <div className={s.body}>
          <Skeleton width="40%" height={16} />
          <Skeleton width="80%" height={28} />
          <Skeleton height={120} />
        </div>
      </div>
      <TrustFooter showHelp={false} />
    </PublicShell>
  );
}

/** Focus the result headline once so screen readers announce the result. */
function useFocusHeadline() {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    document.getElementById('result-title')?.focus({ preventScroll: true });
  }, []);
}

/** "12 Dec" this year, "12 Dec 2025" otherwise. */
function shortDate(iso: string | null): string {
  if (!iso) return '';
  const full = fmtDate(iso);
  const year = fmtDate(new Date()).slice(-4);
  return full.endsWith(year) ? full.slice(0, -5) : full;
}

function Genuine({ p, token }: { p: ResultPayload; token: string }) {
  useFocusHeadline();
  const brand = brandStyle(p.client?.theme_color);
  const clientName = p.client?.name || 'iinovon';
  const facts: Array<[string, string]> = [];
  if (p.tag?.serial) facts.push(['Serial', p.tag.serial]);
  if (p.product?.sku) facts.push(['SKU', p.product.sku]);
  if (p.tag?.batch_code) facts.push(['Batch', p.tag.batch_code]);
  for (const d of p.product?.details ?? []) if (d.label && d.value) facts.push([d.label, d.value]);
  const showTaps = p.settings.show_tap_count && p.tag && p.tag.taps > 0;
  const logo = p.client?.logo_url
    // eslint-disable-next-line @next/next/no-img-element -- same-origin logo from the API, no optimisation needed
    ? <img className={s.clientLogo} src={p.client.logo_url} alt={clientName} height={32} />
    : <Logo width={93} />;

  return (
    <PublicShell hideTrust header={
      <ResultHead tone="brand" brand={brand} logo={logo} eyebrow="TRUTAG checked this tag" headline="Genuine"
        meaning={`A real ${clientName} product. ${fmtDateTime(p.at)}.`} />
    }>
      <div className={s.page} style={brand}>
        <section className={s.body} aria-label="Product">
          <div className={s.product}>
            <div style={{ minWidth: 0 }}>
              <p className={s.clientName}>{clientName}</p>
              {p.product?.name ? <h2 className={s.productName}>{p.product.name}</h2> : null}
            </div>
            {showTaps ? (
              <p className={s.taps}>
                <span className={s.tapsNum}>{p.tag!.taps}</span>
                <span className={s.tapsLabel} style={{ display: 'block' }}>
                  {p.tag!.taps === 1 ? 'tap' : 'taps'} since {shortDate(p.tag!.first_tap_at ?? p.at)}
                </span>
              </p>
            ) : null}
          </div>
          {facts.length ? (
            <dl className={s.facts}>
              {facts.map(([label, value], i) => (
                <div key={`${label}-${i}`} className={s.fact}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </section>
        <div className={s.actions}>
          {p.settings.show_warranty_button && p.form_token ? (
            <Link href={withFrom('/warranty', token)} className={cx(s.action, s.actionBrand, s.actionGrow)}>Register warranty</Link>
          ) : null}
          <Link href={withFrom('/report', token)} className={cx(s.action, s.actionOutline, s.actionTall, !p.settings.show_warranty_button && s.actionGrow)}>Report</Link>
        </div>
      </div>
      <TrustFooter from={token} />
    </PublicShell>
  );
}

function NotGenuine({ p, token }: { p: ResultPayload; token: string }) {
  useFocusHeadline();
  return (
    <PublicShell hideTrust header={
      <ResultHead tone="not_genuine" eyebrow="TRUTAG checked this tag" headline="Not genuine"
        meaning="This tag did not pass the check. Do not trust this product." />
    }>
      <div className={s.page}>
        <section className={cx(s.body, s.bodyLg)} aria-labelledby="todo">
          <h2 id="todo" className={s.sectionTitle}>What to do now</h2>
          <ol className={s.steps}>
            <li>Don’t pay for it, or keep the receipt if you already have.</li>
            <li>Tell us where you found it. It helps the brand stop copies.</li>
            <li>Check you tapped the tag itself, not a link someone sent you.</li>
          </ol>
          <p className={cx(s.small, s.muted)}>
            Checked {fmtDateTime(p.at)}{p.reference ? <> · reference {p.reference}</> : null}
          </p>
        </section>
        <div className={cx(s.actions, s.actionsCol)}>
          <Link href={withFrom('/report', token)} className={cx(s.action, s.actionInk)}>Report this product</Link>
          <Link href={withFrom('/help', token)} className={cx(s.action, s.actionOutline)}>How to check a product</Link>
        </div>
      </div>
      <TrustFooter showHelp={false} />
    </PublicShell>
  );
}

function Reused({ token }: { token: string }) {
  useFocusHeadline();
  return (
    <PublicShell hideTrust header={
      <ResultHead tone="link_used" eyebrow="This link was already used" headline="Tap the tag itself"
        meaning="A copied or shared link can’t prove anything. Only a fresh tap on the tag can." />
    }>
      <div className={s.page}>
        <section className={cx(s.body, s.bodyLg)} aria-labelledby="why">
          <h2 id="why" className={s.sectionTitle}>Why you see this</h2>
          <p>Each tap makes a new one-time link. This one was opened before, so it may have been copied from a real tag onto a fake one.</p>
          <p className={s.muted}>If you tapped the product’s tag just now and still see this, report it.</p>
        </section>
        <div className={cx(s.actions, s.actionsCol)}>
          <Link href={withFrom('/help', token)} className={cx(s.action, s.actionInk)}>How to check a product</Link>
          <Link href={withFrom('/report', token)} className={cx(s.action, s.actionOutline)}>Report this</Link>
        </div>
      </div>
      <TrustFooter showHelp={false} />
    </PublicShell>
  );
}
