'use client';
/**
 * Tooltips for the whole app.
 *
 * <TooltipLayer/> (mounted once in the root layout) shows a styled tooltip for any element with
 * `data-tip="…"`, on hover (short delay) and on keyboard focus. Plain `title="…"` attributes are
 * upgraded the first time they are hovered, so old code gets the same tooltip without a native one.
 * Escape, scrolling or leaving the element hides it. The tooltip is linked with aria-describedby.
 * Every other button, link, menu item, tab and switch gets a tooltip too: a description for
 * common actions (ACTION_TIPS), otherwise its own label.
 *
 *   <button data-tip="Download the list as CSV">…</button>
 *   <InfoTip tip="Taps where the tag's signature didn't match." />   // small ⓘ next to a label
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';
import s from './ui.module.css';

const SHOW_DELAY = 1500; // hover this long before a tooltip shows
const TIP_ID = 'app-tooltip';

/** What common actions do, by their (lower-case) label. */
const ACTION_TIPS: Record<string, string> = {
  save: 'Save your changes',
  'save changes': 'Save your changes',
  cancel: 'Close without saving',
  close: 'Close this',
  discard: 'Undo the changes you haven’t saved',
  edit: 'Change the details',
  delete: 'Remove it for good',
  remove: 'Remove it',
  back: 'Go back to the previous page',
  next: 'Go to the next step',
  previous: 'Go to the previous step',
  continue: 'Go to the next step',
  done: 'Finish and close',
  filters: 'Show or hide the filters for this list',
  'clear all': 'Remove every filter and the search',
  'clear filters': 'Remove every filter and the search',
  'clear search': 'Remove the search text',
  'export csv': 'Download this list as a CSV file (opens in Excel)',
  'download csv': 'Download this list as a CSV file (opens in Excel)',
  'export selected': 'Download only the selected rows as a CSV file',
  download: 'Download the file to this computer',
  retry: 'Try loading it again',
  'try again': 'Try again',
  'sign out': 'Sign out of TRUTAG on this device',
  'sign in': 'Sign in with your email and password',
  'my profile': 'Your details, password and sign-in history',
  menu: 'Open the navigation menu',
  'close menu': 'Close the navigation menu',
  actions: 'More actions for this item',
  'switch theme': 'Switch between the dark and light theme',
  'show password': 'Show the password you typed',
  'hide password': 'Hide the password',
  'select all rows on this page': 'Select or clear every row on this page',
  'skip to content': 'Jump past the menu to the page content',
};

const AUTO = 'button, a[href], [role="menuitem"], [role="tab"], [role="switch"], summary, input[type="checkbox"], input[type="radio"], select';

/** A tooltip for an element with no data-tip: a known action's description, else its own label. */
function autoTip(el: HTMLElement): string {
  const own = el.getAttribute('aria-label')
    || (el instanceof HTMLInputElement || el instanceof HTMLSelectElement ? (el.labels?.[0]?.textContent ?? '') : el.textContent) || '';
  const text = own.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const known = ACTION_TIPS[text.toLowerCase()];
  if (known) return known;
  return text;
}

function targetOf(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null;
  let el = node.closest<HTMLElement>('[data-tip], [title]');
  if (!el) {
    // No tooltip set: give every control one automatically.
    const c = node.closest<HTMLElement>(AUTO);
    if (!c || c.closest('svg')) return null;
    const t = autoTip(c);
    if (!t) return null;
    c.setAttribute('data-tip', t);
    return c;
  }
  if (el.closest('svg') || el.tagName === 'IFRAME') return null;
  // Upgrade a native title once: keep it as the tooltip text and stop the browser's own tooltip.
  const title = el.getAttribute('title');
  if (title && !el.hasAttribute('data-tip')) {
    el.setAttribute('data-tip', title);
    if (!el.getAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', title);
    el.removeAttribute('title');
  }
  return el.getAttribute('data-tip') ? el : null;
}

export function TooltipLayer() {
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tip = tipRef.current!;
    let current: HTMLElement | null = null;
    let timer: number | undefined;

    const place = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const t = tip.getBoundingClientRect();
      const gap = 8;
      let top = r.top - t.height - gap;
      let below = false;
      if (top < 4) { top = r.bottom + gap; below = true; }
      let left = r.left + r.width / 2 - t.width / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8));
      tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      tip.dataset.side = below ? 'bottom' : 'top';
    };
    const show = (el: HTMLElement) => {
      current = el;
      tip.textContent = el.getAttribute('data-tip') || '';
      tip.hidden = false;
      place(el);
      tip.dataset.open = 'true';
      const ids = (el.getAttribute('aria-describedby') || '').split(' ').filter(Boolean);
      if (!ids.includes(TIP_ID)) el.setAttribute('aria-describedby', [...ids, TIP_ID].join(' '));
    };
    const hide = () => {
      window.clearTimeout(timer);
      if (current) {
        const ids = (current.getAttribute('aria-describedby') || '').split(' ').filter((x) => x && x !== TIP_ID);
        if (ids.length) current.setAttribute('aria-describedby', ids.join(' ')); else current.removeAttribute('aria-describedby');
      }
      current = null;
      tip.dataset.open = 'false';
      tip.hidden = true;
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = targetOf(e.target);
      if (el === current) return;
      hide();
      if (el) timer = window.setTimeout(() => show(el), SHOW_DELAY);
    };
    const onOut = (e: PointerEvent) => {
      const to = e.relatedTarget as Node | null;
      if (current && to && current.contains(to)) return;
      if (!current) { window.clearTimeout(timer); return; }
      hide();
    };
    const onFocus = (e: FocusEvent) => {
      const el = targetOf(e.target);
      hide();
      // Only keyboard focus shows a tip right away (mouse clicks also focus buttons).
      if (el && (e.target as HTMLElement).matches?.(':focus-visible')) show(el);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && current) hide(); };
    const onClick = (e: MouseEvent) => {
      // Touch / click on an ⓘ toggles its tip; any other click hides the open one.
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-tip-toggle]');
      if (el) { if (current === el) hide(); else { hide(); show(el); } return; }
      hide();
    };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);

  return <div ref={tipRef} id={TIP_ID} role="tooltip" className={s.tooltip} hidden />;
}

/** Small ⓘ that explains the thing next to it. Hover, focus or tap to read. */
export function InfoTip({ tip, label }: { tip: string; label?: string }) {
  return (
    <button
      type="button"
      className={s.infoTip}
      data-tip={tip}
      data-tip-toggle=""
      aria-label={label ? `About ${label}` : 'More info'}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <Icon name="info" size={14} strokeWidth={2} />
    </button>
  );
}

/** Wrap any content to give it a tooltip (non-interactive content gets tabIndex so keyboards can reach it). */
export function Tip({ tip, children, focusable }: { tip: string; children: ReactNode; focusable?: boolean }) {
  return <span data-tip={tip} tabIndex={focusable ? 0 : undefined} className={s.tipWrap}>{children}</span>;
}
