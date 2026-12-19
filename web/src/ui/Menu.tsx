'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './Button';
import { Icon, type IconName } from './Icon';
import s from './ui.module.css';

export interface MenuItem {
  label: ReactNode;
  onSelect?: () => void;
  /** Navigate instead of onSelect. */
  href?: string;
  icon?: IconName;
  /** Red text; danger items are always moved to the end. */
  danger?: boolean;
  /** Disabled items stay focusable and show `reason`. */
  disabled?: boolean;
  /** Why it is disabled ("Activate them first."), or a hint line. */
  reason?: ReactNode;
  /** Set false to hide the item (e.g. role lacks permission). */
  visible?: boolean;
  /** Tooltip: what choosing this item does. */
  tip?: string;
}

export interface MenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'aria-controls': string | undefined;
  onClick: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
}

export interface MenuProps {
  items: MenuItem[];
  /** Renders the trigger; spread the props onto a <button>. */
  trigger: (p: MenuTriggerProps) => ReactNode;
  /** Small caps heading inside the menu. */
  heading?: ReactNode;
  /** Horizontal alignment to the trigger. */
  align?: 'start' | 'end';
  /** Accessible name of the menu (defaults to heading text). */
  label?: string;
}

/** Popup menu: role="menu", arrow keys / Home / End, Esc closes and returns focus, danger last. */
export function Menu({ items, trigger, heading, align = 'end', label }: MenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusFirst = useRef<'first' | 'last'>('first');
  const id = useId().replace(/:/g, '');

  const visible = items.filter((i) => i.visible !== false);
  const ordered = [...visible.filter((i) => !i.danger), ...visible.filter((i) => i.danger)];
  const firstDanger = ordered.findIndex((i) => i.danger);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) btnRef.current?.focus();
  }, []);

  const place = useCallback(() => {
    const b = btnRef.current?.getBoundingClientRect();
    const m = menuRef.current;
    if (!b || !m) return;
    const mw = m.offsetWidth, mh = m.offsetHeight, gap = 4, pad = 8;
    let left = align === 'end' ? b.right - mw : b.left;
    left = Math.max(pad, Math.min(left, window.innerWidth - mw - pad));
    let top = b.bottom + gap;
    if (top + mh > window.innerHeight - pad && b.top - gap - mh > pad) top = b.top - gap - mh;
    setPos({ top, left });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const els = () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []);
    setTimeout(() => { const l = els(); (focusFirst.current === 'last' ? l[l.length - 1] : l[0])?.focus(); }, 0);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) close(false);
    };
    const onScroll = () => place();
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, close, place]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []);
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') { close(false); }
  };

  const select = (item: MenuItem) => {
    if (item.disabled) return;
    close(!item.href);
    item.onSelect?.();
  };

  const triggerProps: MenuTriggerProps = {
    ref: btnRef,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? `${id}-m` : undefined,
    onClick: () => { focusFirst.current = 'first'; setOpen((o) => !o); },
    onKeyDown: (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); focusFirst.current = 'first'; setOpen(true); }
      if (e.key === 'ArrowUp') { e.preventDefault(); focusFirst.current = 'last'; setOpen(true); }
    },
  };

  return (
    <>
      {trigger(triggerProps)}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menuRef}
              id={`${id}-m`}
              role="menu"
              aria-label={label || (typeof heading === 'string' ? heading : 'Actions')}
              className={s.menu}
              style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
              onKeyDown={onMenuKey}
            >
              {heading ? <p className={`${s.menuLabel} overline`} aria-hidden="true">{heading}</p> : null}
              {ordered.map((item, i) => {
                const cls = `${s.menuItem} ${item.danger ? s.menuDanger : ''}`;
                const reasonId = item.reason ? `${id}-r${i}` : undefined;
                const body = (
                  <>
                    <span className={s.menuItemRow}>{item.icon ? <Icon name={item.icon} size={16} /> : null}{item.label}</span>
                    {item.reason ? <span id={reasonId} className={s.menuHint}>{item.reason}</span> : null}
                  </>
                );
                return (
                  <div key={i} role="none">
                    {i === firstDanger && i > 0 ? <hr className={s.menuSep} aria-hidden="true" /> : null}
                    {item.href && !item.disabled ? (
                      <Link href={item.href} role="menuitem" tabIndex={-1} data-tip={item.tip} className={cls} onClick={() => select(item)} aria-describedby={reasonId}>{body}</Link>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        tabIndex={-1}
                        data-tip={item.tip}
                        className={cls}
                        aria-disabled={item.disabled || undefined}
                        aria-describedby={reasonId}
                        onClick={() => select(item)}
                      >
                        {body}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export interface RowMenuProps {
  items: MenuItem[];
  /** Accessible name of the ⋯ button, e.g. "Actions for Sana Malik". */
  label: string;
  heading?: ReactNode;
}

const textOf = (n: ReactNode): string => (typeof n === 'string' || typeof n === 'number' ? String(n) : '');

/**
 * A table row's actions, all visible in the last column (no ⋯ menu): one compact button per item,
 * danger items last and red. Items with an icon show the icon (name in the tooltip and aria-label);
 * items without one show their label as text. Disabled items stay focusable and give the reason in the tooltip.
 * Renders nothing when no item is visible. `label` names the group, e.g. "Actions for Sana Malik".
 */
export function RowMenu({ items, label }: RowMenuProps) {
  const visible = items.filter((i) => i.visible !== false);
  if (!visible.length) return null;
  const ordered = [...visible.filter((i) => !i.danger), ...visible.filter((i) => i.danger)];
  return (
    <div className={s.rowActions} role="group" aria-label={label} onClick={(e) => e.stopPropagation()}>
      {ordered.map((it, i) => {
        const name = textOf(it.label);
        const why = textOf(it.reason);
        const tip = it.disabled && why ? `${name}: ${why}` : it.tip ? `${name}. ${it.tip}` : name;
        const cls = [s.rowAct, it.icon ? s.rowActIcon : s.rowActText, it.danger && s.rowActDanger].filter(Boolean).join(' ');
        const body = it.icon ? <Icon name={it.icon} size={16} /> : it.label;
        const a11y = it.icon ? { 'aria-label': name } : {};
        if (it.href && !it.disabled) {
          return <Link key={i} href={it.href} className={cls} data-tip={tip} {...a11y}>{body}</Link>;
        }
        return (
          <button
            key={i}
            type="button"
            className={cls}
            data-tip={tip}
            aria-disabled={it.disabled || undefined}
            onClick={() => { if (!it.disabled) it.onSelect?.(); }}
            {...a11y}
          >
            {body}
          </button>
        );
      })}
    </div>
  );
}
