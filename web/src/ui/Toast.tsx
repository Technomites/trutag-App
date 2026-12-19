'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import s from './ui.module.css';

export interface ToastAction { label: string; onClick: () => void }
export interface ToastOptions { action?: ToastAction; /** ms; default 2600, or 6000 with an action */ duration?: number }
type ToastFn = (message: string, opts?: ToastOptions) => void;

const Ctx = createContext<ToastFn | null>(null);

interface Current { id: number; message: string; action?: ToastAction; duration: number }

/** Mounted once in the root layout. Bottom centre, one at a time, role="status". */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [cur, setCur] = useState<Current | null>(null);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toast = useCallback<ToastFn>((message, opts = {}) => {
    seq.current += 1;
    setCur({ id: seq.current, message, action: opts.action, duration: opts.duration ?? (opts.action ? 6000 : 2600) });
  }, []);

  useEffect(() => {
    if (!cur) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCur(null), cur.duration);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [cur]);

  const pause = () => { if (timer.current) clearTimeout(timer.current); };
  const resume = () => { if (cur) timer.current = setTimeout(() => setCur(null), 2000); };

  return (
    <Ctx.Provider value={toast}>
      {children}
      <div className={s.toastRegion} role="status" aria-live="polite" aria-atomic="true">
        {cur ? (
          <div key={cur.id} className={s.toast} onMouseEnter={pause} onMouseLeave={resume} onFocus={pause} onBlur={resume}>
            <span>{cur.message}</span>
            {cur.action ? (
              <button
                type="button"
                className={`${s.btn} ${s.toastAction}`}
                onClick={() => { const a = cur.action; setCur(null); a?.onClick(); }}
              >
                {cur.action.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Ctx.Provider>
  );
}

/** const toast = useToast(); toast('Product saved'); toast('2 alerts marked as checked', { action: { label: 'Undo', onClick } }) */
export function useToast(): ToastFn {
  const t = useContext(Ctx);
  return useMemo(() => t || ((m: string) => { if (typeof window !== 'undefined') console.warn('ToastProvider missing:', m); }), [t]);
}
