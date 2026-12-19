/** Theme choice: stored in localStorage + a cookie (so a server can read it later). Dark is the default. */
export type Theme = 'dark' | 'light';
export const THEME_KEY = 'ts_theme';

/** Inline script for <head>: sets data-theme on <html> before first paint (no flash). */
export const THEME_SCRIPT = `(function(){try{var k='${THEME_KEY}',t=localStorage.getItem(k);if(t!=='light'&&t!=='dark'){var m=document.cookie.match(/(?:^|; )${THEME_KEY}=(light|dark)/);t=m?m[1]:'dark'}document.documentElement.setAttribute('data-theme',t)}catch(e){document.documentElement.setAttribute('data-theme','dark')}})()`;

export function getTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function setTheme(t: Theme): void {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode */ }
  document.cookie = `${THEME_KEY}=${t}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new CustomEvent('ts-theme', { detail: t }));
}
