'use client';
// Last-resort boundary: the root layout itself failed, so this renders its own <html>/<body>, styles, fonts and theme.
import '@fontsource/montserrat/latin-400.css';
import '@fontsource/montserrat/latin-500.css';
import '@fontsource/montserrat/latin-600.css';
import '@fontsource/montserrat/latin-700.css';
import './globals.css';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { THEME_KEY, THEME_SCRIPT } from '@/lib/theme';
import { Button, Logo } from '@/ui';
import { Reference, errorDigest, useErrorRetry } from './_errors/ErrorViews';

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const onRetry = useErrorRetry(error, retry);
  const digest = errorDigest(error);
  const path = usePathname() || '';
  const home = path.startsWith('/super-admin') ? '/super-admin' : path.startsWith('/console') ? '/console/overview' : path.startsWith('/dashboard') ? '/dashboard/overview' : '/help';
  // The inline script only runs on a server render; apply the saved theme on a client render too.
  useEffect(() => {
    let t: string | null = null;
    try { t = localStorage.getItem(THEME_KEY); } catch { /* private mode */ }
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  }, []);
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <title>Something went wrong · TRUTAG Signal</title>
        <meta name="robots" content="noindex" />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <main id="main" style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', padding: 'var(--space-8) var(--space-4)' }}>
          <Logo width={93} />
          <div role="alert" className="stack" style={{ margin: 'auto', maxWidth: 'var(--form-max)', textAlign: 'center', alignItems: 'center' }}>
            <p className="overline green">Error</p>
            <h1>Something went wrong</h1>
            <p className="muted">TRUTAG couldn’t load this page. Try again in a moment.</p>
            <div className="row" style={{ justifyContent: 'center', marginTop: 'var(--space-2)' }}>
              <Button variant="primary" icon="refresh" onClick={onRetry}>Try again</Button>
              {/* Full reload: the app's router may be the thing that broke. */}
              <a className="link-button" href={home} style={{ alignSelf: 'center' }}>Go back to the start</a>
            </div>
            <Reference digest={digest} />
          </div>
        </main>
      </body>
    </html>
  );
}
