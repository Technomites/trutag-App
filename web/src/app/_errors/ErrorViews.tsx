'use client';
// Shared bodies for the error.tsx / not-found.tsx boundaries (X_NotFound, X_Error).
// Plain words, a way back, never a stack trace or raw message. The digest (server log id) is shown as a short reference.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { Button, ButtonLink, EmptyState, Logo, ThemeToggle } from '@/ui';
import { PublicShell } from '@/ui/shells/PublicShell';
import { TrustFooter, cx, styles as ps } from '../(public)/_components/parts';

/** Server-side errors carry `digest` (matches the server log). Client errors usually don't. */
export function errorDigest(error: unknown): string | null {
  const d = error && typeof error === 'object' && 'digest' in error ? (error as { digest?: unknown }).digest : null;
  return typeof d === 'string' && d ? d : null;
}

/** A new deploy can leave an old tab asking for files that no longer exist: only a full reload fixes that. */
function isChunkError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null;
  return !!e && (e.name === 'ChunkLoadError' || /Loading (CSS )?chunk [\w-]+ failed|Failed to fetch dynamically imported module/i.test(e.message || ''));
}

/** Logs the error (dev console / browser reporting) and returns a retry that also handles stale-deploy chunk errors. */
export function useErrorRetry(error: unknown, retry: () => void): () => void {
  useEffect(() => { console.error(error); }, [error]);
  return () => { if (isChunkError(error)) window.location.reload(); else retry(); };
}

export function Reference({ digest, className }: { digest: string | null; className?: string }) {
  if (!digest) return null;
  return <p className={cx('caption', 'muted', className)} style={{ textAlign: 'center' }}>Reference: <span className="mono">{digest}</span></p>;
}

/** In-shell (console / dashboard) error: the sidebar stays, the panel shows what to do. */
export function ShellError({ error, retry, homeHref, homeLabel = 'Go to overview' }: { error: unknown; retry: () => void; homeHref: string; homeLabel?: string }) {
  const onRetry = useErrorRetry(error, retry);
  const digest = errorDigest(error);
  return (
    <div role="alert" style={{ paddingBlock: 'var(--space-16)' }}>
      <EmptyState
        as="h1"
        tone="danger"
        icon="alert"
        title="Something went wrong on this page"
        action={<Button variant="primary" icon="refresh" onClick={onRetry}>Try again</Button>}
        secondary={<ButtonLink href={homeHref}>{homeLabel}</ButtonLink>}
      >
        Your data is safe. Try again, or go back and open the page from the menu.{digest ? ' If it keeps happening, send the reference below to support.' : ''}
      </EmptyState>
      <Reference digest={digest} />
    </div>
  );
}

/** In-shell 404: a bad link or an id that doesn't exist. */
export function ShellNotFound({ homeHref, homeLabel = 'Go to overview', secondary, children }: {
  homeHref: string; homeLabel?: string; secondary?: { href: string; label: string }; children?: ReactNode;
}) {
  return (
    <div style={{ paddingBlock: 'var(--space-16)' }}>
      <EmptyState
        as="h1"
        icon="search"
        title={<><span className="overline green" style={{ display: 'block', marginBottom: 'var(--space-2)' }}>404</span>This page doesn’t exist</>}
        action={<ButtonLink variant="primary" href={homeHref}>{homeLabel}</ButtonLink>}
        secondary={secondary ? <ButtonLink href={secondary.href}>{secondary.label}</ButtonLink> : undefined}
      >
        {children ?? 'The link may be old, or the item was removed.'}
      </EmptyState>
    </div>
  );
}

/** Customer (phone) pages: same look as Tap again, always a next step. */
export function PublicError({ error, retry }: { error: unknown; retry: () => void }) {
  const onRetry = useErrorRetry(error, retry);
  const digest = errorDigest(error);
  return (
    <PublicShell hideTrust>
      <div className={ps.tapAgain} role="alert">
        <h1 className={ps.tapAgainTitle}>Something went wrong.</h1>
        <p className={ps.bodyLg}>We couldn’t show this page just now. Wait a moment, then try again.</p>
        <p className={cx(ps.bodyLg, ps.muted)} style={{ maxWidth: 320 }}>
          Checking a product? Tap the tag again. Results only show right after a tap.
        </p>
        <div className={cx(ps.actions, ps.actionsCol)} style={{ alignSelf: 'stretch', marginTop: 'var(--space-2)' }}>
          <button type="button" className={cx(ps.action, ps.actionInk)} onClick={onRetry}>Try again</button>
          <Link href="/help" className={cx(ps.action, ps.actionOutline)}>How to check a product</Link>
        </div>
        <Reference digest={digest} className={ps.muted} />
      </div>
      <TrustFooter showHelp={false} />
    </PublicShell>
  );
}

/** Pages outside the app shells (sign-in, reset, invite...): logo + centred message, like the root 404. */
export function PlainError({ error, retry }: { error: unknown; retry: () => void }) {
  const onRetry = useErrorRetry(error, retry);
  const digest = errorDigest(error);
  const p = usePathname() || ''; const signIn = p.startsWith('/console') || p.startsWith('/super-admin') ? '/super-admin' : '/admin';
  return (
    <main id="main" className="plain-page">
      <div className="plain-top">
        <Logo width={93} />
        <ThemeToggle />
      </div>
      <div role="alert" className="stack" style={{ margin: 'auto', maxWidth: 'var(--form-max)', textAlign: 'center', alignItems: 'center' }}>
        <p className="overline green">Error</p>
        <h1>Something went wrong</h1>
        <p className="muted">This page didn’t load properly. Try again in a moment.</p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 'var(--space-2)' }}>
          <Button variant="primary" icon="refresh" onClick={onRetry}>Try again</Button>
          <ButtonLink href={signIn}>Go to sign in</ButtonLink>
        </div>
        <Reference digest={digest} />
      </div>
    </main>
  );
}

