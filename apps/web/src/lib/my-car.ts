import { useSyncExternalStore } from 'react';

/** The car a shopper said they drive. Kept in this browser only (no account), like the cart's guest secret. */
export type MyCar = { modelId: string; modelName: string; variantId?: string; engineName?: string; year?: number };

const KEY = 'myCar';
export const MY_CAR_EVENT = 'mycar:changed';
export const MY_CAR_OPEN_EVENT = 'mycar:open';

const short = (name: string) => name.replace(/^Renault\s+/i, '').trim();

let cache: { raw: string | null; value: MyCar | null } = { raw: null, value: null };

function parse(raw: string | null): MyCar | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<MyCar>;
    if (typeof v.modelId !== 'string' || !v.modelId || typeof v.modelName !== 'string') return null;
    return {
      modelId: v.modelId,
      modelName: v.modelName,
      ...(typeof v.variantId === 'string' && v.variantId ? { variantId: v.variantId } : {}),
      ...(typeof v.engineName === 'string' && v.engineName ? { engineName: v.engineName } : {}),
      ...(Number.isInteger(v.year) ? { year: v.year } : {}),
    };
  } catch {
    return null;
  }
}

/** The same object is returned until the stored text changes, as useSyncExternalStore requires. */
export function getMyCar(): MyCar | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
  if (raw !== cache.raw) cache = { raw, value: parse(raw) };
  return cache.value;
}

export function setMyCar(car: MyCar | null) {
  try {
    if (car) window.localStorage.setItem(KEY, JSON.stringify(car));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage can be blocked (private mode): the choice then lasts only until the page is closed.
  }
  window.dispatchEvent(new Event(MY_CAR_EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(MY_CAR_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(MY_CAR_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** The saved car, or null (always null on the server and during hydration, so the first render matches). */
export function useMyCar(): MyCar | null {
  return useSyncExternalStore(subscribe, getMyCar, () => null);
}

export const openMyCar = () => window.dispatchEvent(new Event(MY_CAR_OPEN_EVENT));

export const carLabel = (c: MyCar) => [short(c.modelName), c.engineName, c.year].filter(Boolean).join(' · ');

type Link = { modelId?: string; years?: { year: number; variantId?: string | null }[] };
export type FitState = 'fits' | 'nofit' | 'unknown';

/**
 * Does a part fit the saved car? A part with no vehicle links is not tied to a car ("unknown"). Otherwise some link must
 * be the car's model; when the car has an engine and the link lists engines, that engine must be one of them; and when
 * the car has a year and the link lists years, the year must be among them.
 */
export function fitState(links: Link[] | undefined, car: MyCar): FitState {
  if (!links || links.length === 0) return 'unknown';
  const fits = links.some((l) => {
    if (l.modelId !== car.modelId) return false;
    let rows = l.years ?? [];
    if (car.variantId && rows.some((y) => y.variantId)) {
      rows = rows.filter((y) => y.variantId === car.variantId);
      if (rows.length === 0) return false;
    }
    return !car.year || rows.length === 0 || rows.some((y) => y.year === car.year);
  });
  return fits ? 'fits' : 'nofit';
}
