'use client';
import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import { initials } from '@/lib/format';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';
import { InfoTip } from './Tooltip';
import s from './ui.module.css';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

/* ------------------------------------------------------------- StatusPill */

/** What each known status means, shown as the pill's tooltip. */
export const STATUS_TIPS: Record<string, string> = {
  active: 'Working normally. Can be used or sign in.',
  invited: 'Account made but no password yet. Set one with Edit.',
  suspended: 'Temporarily blocked from signing in until an admin activates it.',
  locked: 'Paused after 5 wrong passwords. Unlocks by itself after a while, or an admin can unlock it now.',
  deactivated: 'Switched off. Can’t sign in; past actions stay in the logs.',
  inactive: 'Switched off. Not in use.',
  paused: 'Paused by iinovon. Its users can’t sign in and its tags show a notice.',
  open: 'Needs a look. Nobody has marked it checked yet.',
  checked: 'Someone on the team looked at it and marked it checked.',
  revoked: 'Can no longer be used. A new one must be issued.',
  created: 'Something was added.',
  updated: 'Something was changed.',
  deleted: 'Something was removed.',
  blocked: 'The action was refused (no permission or not allowed).',
  ok: 'Worked.',
  success: 'Worked.',
  failed: 'Didn’t work. See the details.',
  pending: 'Waiting to finish.',
  expired: 'Too old to use any more.',
  encoded: 'Written to a label at an encoding station.',
  in_use: 'Has tags made from it.',
  available: 'Ready to use. No tags made yet.',
  void: 'Cancelled. Taps on this tag show “not genuine”.',
  full: 'No room left for more tags.',
  saved: 'The label was written and checked.',
  set_aside: 'The label failed a check and was put aside, not used.',
  genuine: 'A real product: the tag’s secure signature matched.',
  not_genuine: 'The signature didn’t match: fake, copied or damaged tag.',
  link_used: 'An old link was opened again (a screenshot or shared link), not a fresh tap.',
  manual: 'Taken by a Super Admin with “Back up now”.',
  scheduled: 'Taken automatically by the backup schedule.',
  pre_restore: 'Safety copy taken just before a restore.',
  uploaded: 'A backup file imported from a computer.',
  client_export: 'A client admin downloaded their own data.',
  running: 'Being made right now.',
  done: 'Finished.',
};

export type PillTone = 'green' | 'neutral' | 'warning' | 'danger' | 'outline';

/** Known statuses → [label, tone]. Unknown values fall back to a neutral pill with the raw text. */
export const STATUS_PILLS: Record<string, [string, PillTone]> = {
  active: ['Active', 'green'],
  invited: ['Invited', 'neutral'],
  suspended: ['Suspended', 'warning'],
  locked: ['Locked', 'danger'],
  deactivated: ['Deactivated', 'outline'],
  inactive: ['Inactive', 'outline'],
  open: ['Open', 'danger'],
  checked: ['Checked', 'green'],
  revoked: ['Revoked', 'danger'],
  created: ['Created', 'green'],
  updated: ['Changed', 'neutral'],
  deleted: ['Deleted', 'danger'],
  blocked: ['Blocked', 'danger'],
  ok: ['OK', 'green'],
  success: ['OK', 'green'],
  failed: ['Failed', 'danger'],
  pending: ['Pending', 'neutral'],
  expired: ['Expired', 'outline'],
  encoded: ['Encoded', 'green'],
  in_use: ['In use', 'green'],
  available: ['Available', 'neutral'],
  void: ['Void', 'outline'],
  full: ['Full', 'outline'],
  saved: ['Saved', 'green'],
  set_aside: ['Set aside', 'warning'],
  // Customer results
  genuine: ['Genuine', 'green'],
  not_genuine: ['Not genuine', 'danger'],
  link_used: ['Link already used', 'warning'],
};

export interface StatusPillProps {
  /** e.g. "active", "not_genuine". Case-insensitive. */
  status?: string | null;
  /** Override label. */
  children?: ReactNode;
  /** Override tone. */
  tone?: PillTone;
  /** Tooltip text (defaults to what the status means). Pass "" for none. */
  tip?: string;
  className?: string;
}

/** Text + colour pill (never colour alone). */
export function StatusPill({ status, children, tone, tip, className }: StatusPillProps) {
  const key = String(status || '').toLowerCase().replace(/[\s-]+/g, '_');
  const known = STATUS_PILLS[key];
  const t = tone || known?.[1] || 'neutral';
  const label = children ?? known?.[0] ?? (status ? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ') : '—');
  const toneClass = { green: s.pillGreen, neutral: s.pillNeutral, warning: s.pillWarning, danger: s.pillDanger, outline: s.pillOutline }[t];
  const t2 = tip ?? STATUS_TIPS[key];
  return <span className={cx(s.pill, toneClass, className)} data-tip={t2 || undefined}>{label}</span>;
}

/* ---------------------------------------------------------------- KpiCard */

export interface KpiCardProps {
  label: ReactNode;
  sub?: ReactNode;
  value: ReactNode;
  tone?: 'default' | 'danger' | 'green' | 'warning';
  /** What this number means (tooltip on a small ⓘ after the label). */
  tip?: string;
  /** Extra content under the number row (e.g. a bar). */
  children?: ReactNode;
  className?: string;
}

/** Label, sub-label, big number (40/300). Use inside `.kpi-grid`. */
export function KpiCard({ label, sub, value, tone = 'default', tip, children, className }: KpiCardProps) {
  const toneClass = tone === 'danger' ? s.kpiDanger : tone === 'green' ? s.kpiGreen : tone === 'warning' ? s.kpiWarning : undefined;
  return (
    <section className={cx(s.kpi, className)}>
      <div className={s.kpiTop}>
        <div>
          <h3 className={s.kpiLabel}>{label}{tip ? <InfoTip tip={tip} label={typeof label === 'string' ? label : undefined} /> : null}</h3>
          {sub ? <p className={s.kpiSub}>{sub}</p> : null}
        </div>
        <strong className={cx(s.kpiValue, toneClass)}>{value}</strong>
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------- Empty / Error */

export interface EmptyStateProps {
  title: ReactNode;
  children?: ReactNode;
  icon?: IconName;
  /** Primary action, e.g. <ButtonLink variant="primary" href="...">Add your first product</ButtonLink> */
  action?: ReactNode;
  secondary?: ReactNode;
  tone?: 'default' | 'danger' | 'warning';
  /** Heading level for the title (default h2). */
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
}

/** First-run empty state: title + one sentence + primary action. */
export function EmptyState({ title, children, icon = 'plus', action, secondary, tone = 'default', as: H = 'h2', className }: EmptyStateProps) {
  return (
    <div className={cx(s.empty, className)}>
      <span className={cx(s.emptyIcon, tone === 'danger' && s.emptyIconDanger, tone === 'warning' && s.emptyIconWarning)} aria-hidden="true">
        <Icon name={icon} size={18} strokeWidth={2} />
      </span>
      <H className={s.emptyTitle}>{title}</H>
      {children ? <p className={s.emptyText}>{children}</p> : null}
      {action || secondary ? <div className={s.emptyActions}>{action}{secondary}</div> : null}
    </div>
  );
}

/** "Nothing matches these filters." + Clear all. */
export function NoResults({ onClear, children = 'Try fewer filters or a different search.' }: { onClear?: () => void; children?: ReactNode }) {
  return (
    <EmptyState title="Nothing matches these filters." icon="search" action={onClear ? <Button onClick={onClear}>Clear all</Button> : undefined}>
      {children}
    </EmptyState>
  );
}

export interface ErrorStateProps {
  /** What failed, e.g. "We couldn’t load users." */
  title?: ReactNode;
  children?: ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
}

/** What failed + Retry (filters are kept by the caller). */
export function ErrorState({ title = 'We couldn’t load this.', children = 'Check your connection, then try again. Your filters are kept.', onRetry, retrying }: ErrorStateProps) {
  return (
    <div role="alert">
      <EmptyState title={title} icon="alert" tone="danger" action={onRetry ? <Button onClick={onRetry} loading={retrying} loadingText="Retrying…" icon="refresh">Retry</Button> : undefined}>
        {children}
      </EmptyState>
    </div>
  );
}

/* ----------------------------------------------------------------- Banner */

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';
export interface BannerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: BannerTone;
  /** Bold lead-in ("Email or password is wrong."). */
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}

const BANNER_ICON: Record<BannerTone, IconName> = { info: 'info', success: 'check-circle', warning: 'warning', danger: 'alert' };

/** Inline banner at the top of a form or page. Danger/warning use role="alert", others role="status". */
export function Banner({ tone = 'info', title, children, actions, className, role, ...rest }: BannerProps) {
  const toneClass = { info: s.bannerInfo, success: s.bannerSuccess, warning: s.bannerWarning, danger: s.bannerDanger }[tone];
  return (
    <div role={role ?? (tone === 'danger' || tone === 'warning' ? 'alert' : 'status')} className={cx(s.banner, toneClass, className)} {...rest}>
      <Icon name={BANNER_ICON[tone]} size={18} strokeWidth={2} />
      <div className={s.bannerBody}>
        {title ? <strong className={s.bannerTitle}>{title}</strong> : null}
        {title && children ? ' ' : null}
        {children}
      </div>
      {actions ? <div className={s.bannerActions}>{actions}</div> : null}
    </div>
  );
}

/* --------------------------------------------------------------- Skeleton */

export function Skeleton({ width = '100%', height, style, className }: { width?: string | number; height?: string | number; style?: CSSProperties; className?: string }) {
  return <span aria-hidden="true" className={cx(s.skeleton, className)} style={{ width, height, ...style }} />;
}

/* ------------------------------------------------------------------- Card */

export interface CardProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  title?: ReactNode;
  /** Right side of the header (link or button). */
  action?: ReactNode;
  /** Body has no padding (tables). */
  flush?: boolean;
  /** Short explanation of the card (tooltip on a small ⓘ after the title). */
  help?: string;
  headingLevel?: 'h2' | 'h3';
}

/** Surface card with optional header. No shadow. */
export function Card({ title, action, flush, help, headingLevel: H = 'h2', className, children, ...rest }: CardProps) {
  if (!title && !action) return <section className={cx(flush ? 'card-flush' : 'card', className)} {...rest}>{children}</section>;
  return (
    <section className={cx('card-flush', className)} {...rest}>
      <div className={s.cardHead}>
        {title ? <H className={s.cardTitle}>{title}{help ? <InfoTip tip={help} label={typeof title === 'string' ? title : undefined} /> : null}</H> : <span />}
        {action}
      </div>
      <div className={flush ? s.cardBodyFlush : s.cardBody}>{children}</div>
    </section>
  );
}

/* ----------------------------------------------------------- Avatar/Badge */

export function Avatar({ name, className }: { name: string; className?: string }) {
  return <span className={cx(s.avatar, className)} aria-hidden="true">{initials(name)}</span>;
}

/** Small count badge (red). Give it a label for screen readers: <Badge label="3 open alerts">3</Badge> */
export function Badge({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <span className={s.badge}>
      <span aria-hidden={label ? true : undefined}>{children}</span>
      {label ? <span className="visually-hidden">{label}</span> : null}
    </span>
  );
}

/* --------------------------------------------------------------- KeyValue */

/** Label/value grid: <KeyValue items={[['Role','Admin'],['Clients','All clients']]} /> */
export function KeyValue({ items, className }: { items: Array<[ReactNode, ReactNode]>; className?: string }) {
  return (
    <dl className={cx(s.kv, className)}>
      {items.map(([k, v], i) => (
        <div key={i}><dt>{k}</dt><dd>{v}</dd></div>
      ))}
    </dl>
  );
}
