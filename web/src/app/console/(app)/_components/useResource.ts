'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, type ApiError } from '@/lib/api';

/** GET one JSON resource with loading / error / reload (for non-list endpoints). */
export function useResource<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return;
    const ctl = new AbortController();
    setLoading(true);
    setError(null);
    api<T>(path, { signal: ctl.signal })
      .then((d) => { setData(d); setLoading(false); })
      .catch((e) => {
        if ((e as Error)?.name === 'AbortError') return;
        setError(e as ApiError);
        setLoading(false);
      });
    return () => ctl.abort();
  }, [path, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, setData, loading, error, reload };
}
