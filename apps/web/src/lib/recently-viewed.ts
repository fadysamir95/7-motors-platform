import { useSyncExternalStore } from 'react';

/** Parts whose page the shopper opened, newest first. Kept in this browser only; nothing is sent anywhere. */
const KEY = 'recentlyViewed';
const MAX = 12;
export const RECENT_EVENT = 'recent:changed';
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
export function getRecentlyViewed(): string[] {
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
  window.dispatchEvent(new Event(RECENT_EVENT));
}

/** Puts the part first (moving it up if it was already there). Does nothing when it is already the newest. */
export function recordViewed(id: string) {
  if (!UUID.test(id)) return;
  const current = getRecentlyViewed();
  if (current[0] === id) return;
  write([id, ...current.filter((x) => x !== id)].slice(0, MAX));
}

export const clearRecentlyViewed = () => write(EMPTY);

function subscribe(onChange: () => void) {
  window.addEventListener(RECENT_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(RECENT_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** Viewed part ids (always empty on the server and during hydration, so the first render matches). */
export function useRecentlyViewed(): string[] {
  return useSyncExternalStore(subscribe, getRecentlyViewed, () => EMPTY);
}
