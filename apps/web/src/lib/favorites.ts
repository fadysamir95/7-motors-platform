import { useSyncExternalStore } from 'react';

/** Parts a shopper saved. Kept in this browser only (no account), like "my car". Newest first, at most MAX. */
const KEY = 'favorites';
const MAX = 50;
export const FAVORITES_EVENT = 'favorites:changed';
const EMPTY: string[] = [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let cache: { raw: string | null; value: string[] } = { raw: null, value: EMPTY };

function parse(raw: string | null): string[] {
  if (!raw) return EMPTY;
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return EMPTY;
    const ids = [...new Set(v.filter((x): x is string => typeof x === 'string' && UUID.test(x)))].slice(0, MAX);
    return ids.length ? ids : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** The same array is returned until the stored text changes, as useSyncExternalStore requires. */
export function getFavorites(): string[] {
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
  window.dispatchEvent(new Event(FAVORITES_EVENT));
}

/** Adds the part (at the front) or removes it. Returns true when it is now saved. */
export function toggleFavorite(id: string): boolean {
  const current = getFavorites();
  if (current.includes(id)) {
    write(current.filter((x) => x !== id));
    return false;
  }
  write([id, ...current].slice(0, MAX));
  return true;
}

export const removeFavorite = (id: string) => write(getFavorites().filter((x) => x !== id));

function subscribe(onChange: () => void) {
  window.addEventListener(FAVORITES_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(FAVORITES_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** Saved part ids (always empty on the server and during hydration, so the first render matches). */
export function useFavorites(): string[] {
  return useSyncExternalStore(subscribe, getFavorites, () => EMPTY);
}

export const FAVORITES_MAX = MAX;
