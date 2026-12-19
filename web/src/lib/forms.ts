'use client';
/**
 * Form validation pattern (docs/06): validate on submit, then live on each field; focus the first
 * invalid field; show server `field` errors under that field.
 *
 *   const v = useValidation(values, (x) => ({ name: !x.name.trim() ? 'Enter the product name' : undefined }));
 *   async function onSubmit(e) {
 *     e.preventDefault();
 *     if (!v.submit()) return;                 // shows errors + focuses first invalid
 *     try { await api(...) } catch (err) { if (!v.serverError(err)) setBanner(messageOf(err)); }
 *   }
 *   <TextInput label="Name" error={v.errors.name} ... />
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isApiError } from './api';

export type Errors = Record<string, string | undefined>;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isEmail = (v: string) => EMAIL_RE.test(v.trim());

/** Common copy from docs/06. */
export const MSG = {
  enterEmail: 'Enter your email',
  validEmail: 'Enter a valid email address',
  enterPassword: 'Enter your password',
  enterCode: 'Enter the 6-digit code',
  wrongCode: 'That code didn’t work. Codes change every 30 seconds, so use the newest one.',
  storedCodes: 'Tick the box once you have saved the codes',
} as const;

/** Focus the first element with aria-invalid="true" inside root (after the DOM updates). */
export function focusFirstInvalid(root?: ParentNode | null): void {
  // setTimeout (not rAF): runs after React commits the error state, also in background tabs.
  setTimeout(() => {
    const el = (root || document).querySelector<HTMLElement>('[aria-invalid="true"]');
    el?.focus();
  }, 0);
}

/** Human message for any thrown value. */
export function messageOf(err: unknown, fallback = 'Something went wrong on our side. Try again in a moment.'): string {
  if (isApiError(err)) return err.message || fallback;
  return fallback;
}

export function useValidation<V>(values: V, validate: (v: V) => Errors, opts: { root?: React.RefObject<HTMLElement | null> } = {}) {
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<Errors>({});
  const prev = useRef(values);

  // Clear a server error once its field value changes.
  useEffect(() => {
    const before = prev.current as Record<string, unknown>;
    const now = values as Record<string, unknown>;
    prev.current = values;
    if (!before || !now || typeof now !== 'object') return;
    setServer((s) => {
      let changed = false;
      const next = { ...s };
      for (const k of Object.keys(s)) if (before[k] !== now[k]) { delete next[k]; changed = true; }
      return changed ? next : s;
    });
  }, [values]);

  const live = useMemo(() => (submitted ? validate(values) : {}), [submitted, values, validate]);
  const errors: Errors = useMemo(() => {
    const out: Errors = { ...server };
    for (const [k, m] of Object.entries(live)) if (m) out[k] = m;
    return out;
  }, [live, server]);

  /** Run on submit. Returns true when valid; otherwise focuses the first invalid field. */
  const submit = useCallback((): boolean => {
    setSubmitted(true);
    setServer({});
    const e = validate(values);
    const ok = !Object.values(e).some(Boolean);
    if (!ok) focusFirstInvalid(opts.root?.current);
    return ok;
  }, [validate, values, opts.root]);

  /** Apply an ApiError with `field` under that field. Returns true when it was a field error. */
  const serverError = useCallback((err: unknown): boolean => {
    if (isApiError(err) && err.field) {
      setServer({ [err.field]: err.message });
      focusFirstInvalid(opts.root?.current);
      return true;
    }
    return false;
  }, [opts.root]);

  const reset = useCallback(() => { setSubmitted(false); setServer({}); }, []);

  return { errors, submitted, submit, serverError, setServerErrors: setServer, reset, valid: !Object.values(validate(values)).some(Boolean) };
}
