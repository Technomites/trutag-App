'use client';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { messageOf } from '@/lib/forms';
import { Button, IconButton } from './Button';
import { Banner } from './Feedback';
import { TextInput } from './Field';
import s from './ui.module.css';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Traps Tab inside `ref`, closes on Esc, restores focus to the opener on unmount. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, onEscape?: () => void, initialFocus?: RefObject<HTMLElement | null>) {
  const escRef = useRef(onEscape);
  useEffect(() => { escRef.current = onEscape; });
  useEffect(() => {
    if (!active) return;
    const opener = document.activeElement as HTMLElement | null;
    const first = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) || []).filter((el) => el.offsetParent !== null || el === document.activeElement);
    setTimeout(() => {
      const node = ref.current;
      const target = initialFocus?.current || node?.querySelector<HTMLElement>('[data-autofocus]') || first()[0] || node;
      target?.focus();
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); escRef.current?.(); return; }
      const node = ref.current;
      if (e.key !== 'Tab' || !node) return;
      const els = first();
      if (!els.length) { e.preventDefault(); return; }
      const a = els[0], z = els[els.length - 1];
      if (e.shiftKey && (document.activeElement === a || !node.contains(document.activeElement))) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [active, ref, initialFocus]);
}

/** Dialogs only open after a user action, so document exists; the portal mounts in the same commit (focus can move in). */
function Portal({ children }: { children: ReactNode }) {
  return typeof document === 'undefined' ? null : createPortal(children, document.body);
}

/* ----------------------------------------------------------------- Dialog */

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** One sentence under the title. */
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons row (right aligned). */
  footer?: ReactNode;
  wide?: boolean;
  /** Element to focus first (default: [data-autofocus] or first focusable). */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Show the ✕ button (default true). */
  closeButton?: boolean;
  role?: 'dialog' | 'alertdialog';
}

/** Modal dialog: role="dialog" aria-modal, labelled by its title, focus trapped, Esc closes, focus returns. */
export function Dialog({ open, onClose, title, description, children, footer, wide, initialFocus, closeButton = true, role = 'dialog' }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, '');
  useFocusTrap(ref, open, onClose, initialFocus);
  if (!open) return null;
  return (
    <Portal>
      <div className={s.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div
          ref={ref}
          role={role}
          aria-modal="true"
          aria-labelledby={`${id}-t`}
          aria-describedby={description ? `${id}-d` : undefined}
          tabIndex={-1}
          className={`${s.dialog} ${wide ? s.dialogWide : ''}`}
        >
          <div className={s.dialogHead}>
            <h2 id={`${id}-t`} className={s.dialogTitle}>{title}</h2>
            {closeButton ? <IconButton icon="close" label="Close" ghost onClick={onClose} /> : null}
          </div>
          {description ? <p id={`${id}-d`} className={s.dialogText}>{description}</p> : null}
          {children}
          {footer ? <div className={s.dialogFoot}>{footer}</div> : null}
        </div>
      </div>
    </Portal>
  );
}

/* ---------------------------------------------------------- ConfirmDialog */

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  /** A question: "Revoke Office PC?" */
  title: ReactNode;
  /** One sentence of consequence. */
  children?: ReactNode;
  /** Names the action: "Revoke station". */
  confirmLabel: string;
  /** Busy verb: "Revoking…" */
  busyLabel?: string;
  /** May return a promise; dialog shows busy, closes on success, shows the error message on failure. */
  onConfirm: () => unknown | Promise<unknown>;
  /** Danger (red outline) by default; set false for a primary confirm. */
  danger?: boolean;
  cancelLabel?: string;
  confirmDisabled?: boolean;
  extra?: ReactNode;
}

/** Title as a question, one sentence, Cancel + named action. Esc = Cancel. Initial focus: Cancel. */
export function ConfirmDialog({ open, onClose, title, children, confirmLabel, busyLabel, onConfirm, danger = true, cancelLabel = 'Cancel', confirmDisabled, extra }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) { setErr(null); setBusy(false); } }, [open]);
  const run = async () => {
    setBusy(true); setErr(null);
    try { await onConfirm(); setBusy(false); onClose(); }
    catch (e) { setBusy(false); setErr(messageOf(e)); }
  };
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      title={title}
      role="alertdialog"
      initialFocus={extra ? undefined : cancelRef}
      closeButton={false}
      footer={
        <>
          <Button ref={cancelRef} onClick={onClose} disabled={busy}>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={run} loading={busy} loadingText={busyLabel} disabled={confirmDisabled}>{confirmLabel}</Button>
        </>
      }
    >
      {children ? <div className={s.dialogText}>{children}</div> : null}
      {extra}
      {err ? <Banner tone="danger">{err}</Banner> : null}
    </Dialog>
  );
}

/* ----------------------------------------------------- TypedConfirmDialog */

export interface TypedConfirmDialogProps extends Omit<ConfirmDialogProps, 'confirmDisabled' | 'extra'> {
  /** Text the user must type exactly (e.g. the client name). */
  expected: string;
  /** Label of the field. Default: `Type “<expected>” to confirm`. */
  inputLabel?: ReactNode;
}

/** ConfirmDialog that asks the user to type a name before the danger button works. */
export function TypedConfirmDialog({ expected, inputLabel, open, ...rest }: TypedConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  useEffect(() => { if (open) setTyped(''); }, [open]);
  const match = typed.trim() === expected.trim();
  return (
    <ConfirmDialog
      {...rest}
      open={open}
      confirmDisabled={!match}
      extra={
        <TextInput
          label={inputLabel ?? <>Type <strong>{expected}</strong> to confirm</>}
          value={typed}
          onValueChange={setTyped}
          autoComplete="off"
          spellCheck={false}
          data-autofocus
        />
      }
    />
  );
}

/* ----------------------------------------------------------------- Drawer */

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}

/** Right-side detail panel (audit entry). Same a11y as Dialog; Esc closes. */
export function Drawer({ open, onClose, title, description, children, footer }: DrawerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, '');
  useFocusTrap(ref, open, onClose);
  if (!open) return null;
  return (
    <Portal>
      <div className={`${s.overlay} ${s.drawerOverlay}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} tabIndex={-1} className={s.drawer}>
          <div className={s.dialogHead}>
            <h2 id={`${id}-t`} className={s.dialogTitle}>{title}</h2>
            <IconButton icon="close" label="Close" ghost onClick={onClose} />
          </div>
          {description ? <p className={s.dialogText}>{description}</p> : null}
          {children}
          {footer ? <div className={s.dialogFoot}>{footer}</div> : null}
        </div>
      </div>
    </Portal>
  );
}
