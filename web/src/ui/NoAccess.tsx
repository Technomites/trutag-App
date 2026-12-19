'use client';
import { ButtonLink } from './Button';
import { EmptyState } from './Feedback';

export interface NoAccessProps {
  /** Role name, e.g. "Staff". */
  roleName?: string;
  /** Page/module label, e.g. "Key batches". */
  moduleLabel?: string;
  homeHref?: string;
  /** mailto target for "Ask an admin". */
  adminEmail?: string | null;
}

/** X_NoAccess: explanation + way back. (RequirePermission also logs the attempt.) */
export function NoAccess({ roleName, moduleLabel, homeHref = '/dashboard/overview', adminEmail }: NoAccessProps) {
  return (
    <div style={{ paddingBlock: 'var(--space-16)' }}>
      <EmptyState
        as="h1"
        tone="warning"
        icon="alert"
        title="You don’t have access to this page"
        action={<ButtonLink variant="primary" href={homeHref}>{homeHref.endsWith('/overview') ? 'Go to overview' : 'Go to your home page'}</ButtonLink>}
        secondary={adminEmail ? <a className="link-button" href={`mailto:${adminEmail}?subject=${encodeURIComponent('TRUTAG access request')}`} style={{ alignSelf: 'center' }}>Ask an admin</a> : undefined}
      >
        {roleName && moduleLabel ? (
          <>Your role, <strong>{roleName}</strong>, can’t open <strong>{moduleLabel}</strong>. If you need it for your work, ask an admin to change your role.</>
        ) : (
          <>Your role can’t open this page. If you need it for your work, ask an admin to change your role.</>
        )}
      </EmptyState>
      <p className="caption muted" style={{ textAlign: 'center' }}>The attempt is recorded in the audit trail.</p>
    </div>
  );
}
