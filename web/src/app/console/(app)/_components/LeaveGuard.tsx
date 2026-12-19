'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/ui';

/**
 * Unsaved-changes guard with a real confirm dialog (docs/03 F3): while `dirty`, in-app link clicks open
 * "Leave without saving" and the browser asks before unload/reload.
 * `onLeave` runs (e.g. discard) before navigating.
 */
export function LeaveGuard({ dirty, title, children, onLeave }: { dirty: boolean; title: ReactNode; children: ReactNode; onLeave?: () => void }) {
  const router = useRouter();
  const [target, setTarget] = useState<string | null>(null);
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
      e.preventDefault();
      e.stopPropagation();
      setTarget(url.pathname + url.search + url.hash);
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true); };
  }, [dirty]);

  return (
    <ConfirmDialog
      open={target !== null}
      onClose={() => setTarget(null)}
      title={title}
      confirmLabel="Leave without saving"
      cancelLabel="Stay on this page"
      onConfirm={() => {
        const to = target;
        dirtyRef.current = false;
        onLeave?.();
        if (to) setTimeout(() => router.push(to), 0);
      }}
    >
      {children}
    </ConfirmDialog>
  );
}
