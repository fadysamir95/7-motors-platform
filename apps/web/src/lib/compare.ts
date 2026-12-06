import { useSyncExternalStore } from 'react';

/** Parts picked for the side-by-side comparison. Kept in this browser only; at most MAX (the table gets too wide beyond that). */
const KEY = 'compare';
export const COMPARE_MAX = 3;
export const COMPARE_EVENT = 'compare:changed';
const EMPTY: string[] = [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cache: { raw: string | null; value: string[] } = { raw: null, value: EMPTY };

function parse(raw: string | null): string[] {
  if (!raw) return EMPTY;
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return EMPTY;
    const ids = [...new Set(v.filter((x): x is string => typeof x === 'string' && UUID.test(x)))].slice(0, COMPARE_MAX);
    return ids.length ? ids : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** The same array is returned until the stored text changes, as useSyncExternalStore requires. */
export function getCompare(): string[] {
  if (typeof window === 'undefined') return EMPTY;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return cache.value;
  }
  if (raw !== cache.raw) cache = { raw, value: parse(raw) };
  return cache.value;
}

function write(ids: string[]) {
  const raw = ids.length ? JSON.stringify(ids) : null;
  try {
    if (raw) window.localStorage.setItem(KEY, raw);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked (private mode): the list then lasts only until the page is closed.
    cache = { raw, value: ids.length ? ids : EMPTY };
  }
  window.dispatchEvent(new Event(COMPARE_EVENT));
}

/** Adds the part or takes it out. `full` means it was not added because COMPARE_MAX parts are already chosen. */
export function toggleCompare(id: string): 'added' | 'removed' | 'full' {
  const current = getCompare();
  if (current.includes(id)) {
    write(current.filter((x) => x !== id));
    return 'removed';
  }
  if (current.length >= COMPARE_MAX) return 'full';
  write([...current, id]);
  return 'added';
}

export const removeCompare = (id: string) => write(getCompare().filter((x) => x !== id));
export const clearCompare = () => write(EMPTY);

function subscribe(onChange: () => void) {
  window.addEventListener(COMPARE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(COMPARE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** Part ids chosen for comparison (always empty on the server and during hydration, so the first render matches). */
export function useCompare(): string[] {
  return useSyncExternalStore(subscribe, getCompare, () => EMPTY);
}
