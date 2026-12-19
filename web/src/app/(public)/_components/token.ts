// Shared by server and client components (no 'use client'): view tokens are opaque URL-safe strings.
export function isToken(value: string | string[] | null | undefined): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(value);
}

/** Where "Back to result" goes: the result page, allowed to re-show the copy kept in this tab. */
export const backToResult = (token: string) => `/r/${encodeURIComponent(token)}?back=1`;

/** Link to a customer page that remembers which result the customer came from. */
export const withFrom = (path: string, token: string | null | undefined) =>
  isToken(token) ? `${path}?from=${encodeURIComponent(token)}` : path;
