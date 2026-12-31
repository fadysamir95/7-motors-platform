'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';

type Params = Record<string, string | number | boolean | undefined>;
type State<T> = { key: string; items: T[]; total: number; totalPages: number; failed: boolean };

/**
 * Loads one page of a staff list. `loading` is true whenever the data on screen does not belong to the current
 * filters, so changing a filter never shows stale rows. `update` changes one row locally (after a status change).
 */
export function useAdminList<T extends { id: string }>(path: string, params: Params) {
  const [reloadKey, setReloadKey] = useState(0);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && v !== false) qs.set(k, String(v));
  const key = `${path}?${qs.toString()}|${reloadKey}`;
  const [state, setState] = useState<State<T> | null>(null);

  useEffect(() => {
    let alive = true;
    apiGet(`${path}?${qs.toString()}`)
      .then((d) => {
        if (!alive) return;
        const items: T[] = Array.isArray(d) ? d : d.items ?? [];
        const total: number = d.total ?? items.length;
        const size = Number(d.limit) || Number(qs.get('limit')) || items.length || 1;
        setState({ key, items, total, totalPages: Math.max(1, Math.ceil(total / size)), failed: false });
      })
      .catch(() => alive && setState({ key, items: [], total: 0, totalPages: 1, failed: true }));
    return () => {
      alive = false;
    };
    // `key` covers the path and every parameter of the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loading = state?.key !== key;
  return {
    items: loading ? [] : state?.items ?? [],
    total: loading ? 0 : state?.total ?? 0,
    totalPages: state?.totalPages ?? 1,
    loading,
    failed: !loading && Boolean(state?.failed),
    reload: () => setReloadKey((n) => n + 1),
    /** Reads the same page again and swaps the rows in place, without the loading state. A failure keeps what is shown. */
    refresh: () =>
      apiGet(`${path}?${qs.toString()}`)
        .then((d) => {
          const items: T[] = Array.isArray(d) ? d : d.items ?? [];
          setState((s) => (s && s.key === key ? { ...s, items, total: d.total ?? items.length, failed: false } : s));
        })
        .catch(() => undefined),
    update: (id: string, patch: Partial<T>) =>
      setState((s) => (s ? { ...s, items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) } : s)),
  };
}
