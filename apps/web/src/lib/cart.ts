'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPost, SESSION_KEY } from '@/lib/api';
import { showCartPreview } from '@/lib/cart-preview';
import { partName } from '@/lib/part-name';
import { unitPrice } from '@/lib/pricing';

const CHANGED_EVENT = 'cart:changed';

/** The guest cart secret kept in this browser, if there is one. */
export function getSessionId(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY) || null;
  } catch {
    return null;
  }
}

function forgetSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to forget if storage is blocked.
  }
}

/** The server refuses a cart secret it does not know (for example after the data was reset). */
const isStaleSession = (e: unknown) => e instanceof Error && /Invalid cart session/i.test(e.message);

/** Gets this browser a guest cart the first time something is added. The id is made by the server, never by the browser. */
export async function ensureSession(): Promise<string> {
  const existing = getSessionId();
  if (existing) return existing;
  const { sessionId } = await apiPost('/cart/session');
  try {
    localStorage.setItem(SESSION_KEY, sessionId);
  } catch {
    throw new Error('Cart storage is unavailable');
  }
  return sessionId;
}

/** Tells the header badge (and any open cart page) that the cart changed. */
export function notifyCartChanged() {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export async function addToCart(productId: string, quantity = 1) {
  const qty = Math.min(99, Math.max(1, Math.round(quantity) || 1));
  await ensureSession();
  try {
    await apiPost('/cart/items', { productId, quantity: qty });
  } catch (e) {
    if (!isStaleSession(e)) throw e;
    forgetSession();
    await ensureSession();
    await apiPost('/cart/items', { productId, quantity: qty });
  }
  notifyCartChanged();
}

/** Total number of units in the cart, kept in sync across the page. Stays 0 until something has been added. */
export function useCartCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const refresh = () => {
      const sessionId = getSessionId();
      if (!sessionId) return; // never asks the API (and never creates a cart) for visitors who have not added anything
      apiGet('/cart')
        .then((cart) => setCount((cart?.items ?? []).reduce((sum: number, i: { quantity: number }) => sum + i.quantity, 0)))
        .catch((e) => {
          if (isStaleSession(e)) {
            forgetSession();
            setCount(0);
          }
        });
    };
    refresh();
    window.addEventListener(CHANGED_EVENT, refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      window.removeEventListener(CHANGED_EVENT, refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  return count;
}

export type CartItem = {
  id: string;
  quantity: number;
  product: {
    id: string;
    sku: string;
    partCode?: string | null;
    price: string | number;
    salePrice?: string | number | null;
    isActive?: boolean;
    isPublished?: boolean;
    translations?: { locale: string; name: string }[];
    images?: { url: string }[];
    inventory?: { stock: number; reserved?: number } | null;
  };
};

/** The current cart. Resolves to an empty cart without calling the API when nothing was ever added in this browser. */
export function fetchCart(): Promise<{ items: CartItem[] }> {
  const sessionId = getSessionId();
  if (!sessionId) return Promise.resolve({ items: [] });
  return apiGet('/cart').catch((e) => {
    if (!isStaleSession(e)) throw e;
    forgetSession();
    return { items: [] };
  });
}

/** What the cart preview needs to know about a part. */
type PreviewPart = { id: string; sku: string; price: string | number; salePrice?: string | number | null; translations?: { locale: string; name: string }[]; images?: { url: string }[] };

/** Adds to the cart (the same call as everywhere) and opens the centered cart preview for the part. */
export async function addToCartWithPreview(part: PreviewPart, quantity = 1) {
  await addToCart(part.id, quantity);
  showCartPreview({
    productId: part.id,
    name: partName(part.translations, part.sku),
    image: part.images?.[0]?.url ?? null,
    unitPrice: unitPrice(part),
    added: Math.min(99, Math.max(1, Math.round(quantity) || 1)),
  });
}
