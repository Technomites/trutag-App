'use client';
import Link from 'next/link';
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { getTheme, setTheme } from '@/lib/theme';
import { Button, IconButton } from './Button';
import { Icon } from './Icon';
import s from './ui.module.css';

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

/* ------------------------------------------------------------- PageHeader */

export interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** Back link for nested pages: { href: '/dashboard/users', label: 'Users' } */
  back?: { href: string; label: string };
  /** Right side: max one primary button. */
  actions?: ReactNode;
  /** Small line above the title (e.g. "Step 2 of 3"). */
  eyebrow?: ReactNode;
}

/** Back link, h1, one-line description, actions right. */
export function PageHeader({ title, description, back, actions, eyebrow }: PageHeaderProps) {
  return (
    <header className={s.pageHeader}>
      <div className={s.pageHeaderText}>
        {back ? (
          <Link href={back.href} className={s.backLink}>
            <Icon name="arrow-left" size={16} />
            {back.label}
          </Link>
        ) : null}
        {eyebrow ? <p className="overline green">{eyebrow}</p> : null}
        <h1 tabIndex={-1}>{title}</h1>
        {description ? <p className={s.pageDesc}>{description}</p> : null}
      </div>
      {actions ? <div className={s.pageActions}>{actions}</div> : null}
    </header>
  );
}

/* ------------------------------------------------------------------- Tabs */

export interface TabItem { id: string; label: ReactNode; href?: string }
export interface TabsProps {
  /** Accessible name ("Profile sections"). */
  label: string;
  items: TabItem[];
  /** Current tab id. */
  value: string;
  /** Button tabs (no href) call this. */
  onValueChange?: (id: string) => void;
}

/**
 * Underline tabs. With `href` on items they are links (aria-current="page"), for routed tabs.
 * Without href they are an ARIA tablist; render content in <TabPanel id=... active=...>.
 */
export function Tabs({ label, items, value, onValueChange }: TabsProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  if (items.every((i) => i.href)) {
    return (
      <nav aria-label={label} className={s.tabs}>
        {items.map((i) => (
          <Link key={i.id} href={i.href!} className={s.tab} aria-current={i.id === value ? 'page' : undefined}>{i.label}</Link>
        ))}
      </nav>
    );
  }
  const idx = items.findIndex((i) => i.id === value);
  const onKey = (e: KeyboardEvent) => {
    let n = -1;
    if (e.key === 'ArrowRight') n = (idx + 1) % items.length;
    if (e.key === 'ArrowLeft') n = (idx - 1 + items.length) % items.length;
    if (e.key === 'Home') n = 0;
    if (e.key === 'End') n = items.length - 1;
    if (n >= 0) { e.preventDefault(); onValueChange?.(items[n].id); refs.current[n]?.focus(); }
  };
  return (
    <div role="tablist" aria-label={label} className={s.tabs} onKeyDown={onKey}>
      {items.map((i, k) => (
        <button
          key={i.id}
          ref={(el) => { refs.current[k] = el; }}
          type="button"
          role="tab"
          id={`tab-${i.id}`}
          aria-selected={i.id === value}
          aria-controls={`panel-${i.id}`}
          tabIndex={i.id === value ? 0 : -1}
          className={s.tab}
          onClick={() => onValueChange?.(i.id)}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ id, active, children }: { id: string; active: boolean; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={!active} tabIndex={0}>
      {active ? children : null}
    </div>
  );
}

/* ------------------------------------------------------------ WizardSteps */

export interface WizardStep { id: string; label: ReactNode; optional?: boolean }
export interface WizardStepsProps {
  steps: WizardStep[];
  /** Index of the current step. */
  current: number;
  /** Indexes that are done (✓, reopenable). Default: all before current. */
  done?: number[];
  /** Reopen a done step. Future steps stay locked. */
  onStepClick?: (index: number) => void;
  direction?: 'column' | 'row';
  label?: string;
}

/** Numbered steps; done = ✓ and reopenable; current has aria-current="step"; future locked. */
export function WizardSteps({ steps, current, done, onStepClick, direction = 'column', label = 'Steps' }: WizardStepsProps) {
  const doneSet = new Set(done ?? steps.map((_, i) => i).filter((i) => i < current));
  return (
    <ol className={cx(s.steps, direction === 'row' && s.stepsRow)} aria-label={label}>
      {steps.map((st, i) => {
        const isDone = doneSet.has(i) && i !== current;
        const isCur = i === current;
        const inner = (
          <>
            <span className={s.stepNum} aria-hidden="true">{isDone ? <Icon name="check" size={14} strokeWidth={2.5} /> : i + 1}</span>
            <span>
              {st.label}
              {st.optional ? <span className={s.stepOptional}> (optional)</span> : null}
              {isDone ? <span className="visually-hidden"> (done)</span> : null}
            </span>
          </>
        );
        return (
          <li key={st.id} className={cx(s.step, isCur && s.stepCurrent, isDone && s.stepDone)} aria-current={isCur ? 'step' : undefined}>
            {onStepClick ? (
              <button type="button" className={s.stepBtn} disabled={!isDone && !isCur} onClick={() => onStepClick(i)}>{inner}</button>
            ) : inner}
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------ ThemeToggle */

function subscribe(cb: () => void) {
  window.addEventListener('ts-theme', cb);
  return () => window.removeEventListener('ts-theme', cb);
}

/** Theme switch (dark default). Persists to localStorage + cookie. */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, getTheme, () => 'dark' as const);
  return (
    <IconButton
      className={className}
      icon="theme"
      label="Light mode"
      aria-pressed={theme === 'light'}
      onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
    />
  );
}

/* -------------------------------------------------- Unsaved changes guard */

export const UNSAVED_MESSAGE = 'You have unsaved changes. Leave this page and lose them?';

/**
 * While `dirty`: the browser asks before unload/reload, and in-app <a> clicks ask with confirm().
 * Returns `confirmLeave()` for programmatic navigation: `if (confirmLeave()) router.push(...)`.
 */
export function useUnsavedChanges(dirty: boolean, message: string = UNSAVED_MESSAGE) {
  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(message)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty, message]);
  return { confirmLeave: () => !dirtyRef.current || window.confirm(message) };
}

export interface SaveBarProps {
  dirty: boolean;
  saving?: boolean;
  onSave?: () => void;
  onDiscard: () => void;
  saveLabel?: string;
  savingLabel?: string;
  /** Note shown while dirty. */
  note?: ReactNode;
  /** Submit a form instead of calling onSave. */
  submit?: boolean;
}

/** "Save" + "Discard" + "Unsaved changes…" note. Pair with useUnsavedChanges(dirty). */
export function SaveBar({ dirty, saving, onSave, onDiscard, saveLabel = 'Save changes', savingLabel = 'Saving…', note = 'Unsaved changes.', submit }: SaveBarProps) {
  return (
    <div className={s.saveBar}>
      <Button variant="primary" type={submit ? 'submit' : 'button'} onClick={submit ? undefined : onSave} loading={saving} loadingText={savingLabel} disabled={!dirty}>{saveLabel}</Button>
      {dirty ? <Button onClick={onDiscard} disabled={saving}>Discard</Button> : null}
      {dirty ? <span className="muted label" role="status">{note}</span> : null}
    </div>
  );
}
