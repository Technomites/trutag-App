'use client';

import { useEffect } from 'react';

/** Suffix shown after every page title, per area. Keep in step with the title templates in the layouts. */
export function titleSuffix(pathname: string): string {
  return pathname.startsWith('/console') ? 'iinovon Console' : 'TRUTAG Signal';
}

/**
 * Sets the browser tab title from data a client page has loaded (e.g. a product's name),
 * on top of the static title its layout exports. Pass null/'' while loading to keep the static one.
 */
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    const next = `${title} · ${titleSuffix(window.location.pathname)}`;
    const prev = document.title;
    document.title = next;
    // The router can re-apply the layout's static title after us (e.g. when a page calls history.replaceState).
    // Put ours back only when it is that same static title again; a different title means a real navigation.
    const obs = new MutationObserver(() => { if (document.title === prev) document.title = next; });
    obs.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => { obs.disconnect(); if (document.title === next) document.title = prev; };
  }, [title]);
}
