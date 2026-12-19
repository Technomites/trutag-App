import type { Metadata } from 'next';
import { ButtonLink } from '@/ui/Button';
import { Logo } from '@/ui/Logo';
import { ThemeToggle } from '@/ui/Nav';

export const metadata: Metadata = { title: 'Page not found' };

/**
 * X_NotFound for URLs outside the console and dashboard (those show their own 404 inside the shell).
 * Mostly customers following an old or mistyped link, so the first way out is "How to check a product".
 */
export default function NotFound() {
  return (
    <main id="main" className="plain-page">
      <div className="plain-top">
        <Logo width={93} />
        <ThemeToggle />
      </div>
      <div className="stack" style={{ margin: 'auto', maxWidth: 'var(--form-max)', textAlign: 'center', alignItems: 'center' }}>
        <p className="overline green">404</p>
        <h1>This page doesn’t exist</h1>
        <p className="muted">The link may be old, or the page was moved. To check a product, tap its TRUTAG label with your phone.</p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 'var(--space-2)' }}>
          <ButtonLink variant="primary" href="/help">How to check a product</ButtonLink>
          <ButtonLink href="/admin">Sign in</ButtonLink>
        </div>
      </div>
    </main>
  );
}
