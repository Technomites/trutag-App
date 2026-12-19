'use client';
import { useEffect, useState } from 'react';
import { readStored, type ResultPayload } from './result-store';
import { isToken } from './token';

/** The result the customer came from (`?from=<token>`), read from this tab's sessionStorage after mount. */
export function useFromResult(from: string | string[] | undefined) {
  const token = isToken(from) ? from : null;
  const [state, setState] = useState<{ ready: boolean; payload: ResultPayload | null }>({ ready: false, payload: null });
  useEffect(() => {
    setState({ ready: true, payload: token ? readStored(token) : null });
  }, [token]);
  return { token, ...state };
}

/** Pakistan mobile, 03xx xxxxxxx (spaces or a dash allowed). Same rule as the API. */
export const MOBILE_RE = /^03\d{2}[\s-]?\d{7}$/;
export const isMobile = (v: string) => MOBILE_RE.test(v.trim());

export const TIMED_OUT = 'This page timed out. Tap the tag again.';
