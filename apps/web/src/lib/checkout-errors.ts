import { ApiError } from '@/lib/api';

export type Problem = { productId: string; sku: string; requested?: number; available?: number; unitPrice?: string };

/** What went wrong with an order attempt, in terms the checkout screen can act on. */
export type CheckoutFailure =
  | { kind: 'price'; subtotal: number }
  | { kind: 'stock'; items: Problem[] }
  | { kind: 'unavailable'; items: Problem[] }
  | { kind: 'fields'; fields: Partial<Record<'guestName' | 'guestPhone' | 'deliveryAddress' | 'notes', true>> }
  | { kind: 'empty' }
  | { kind: 'rate' }
  | { kind: 'network' }
  | { kind: 'server' };

const FIELDS = ['guestName', 'guestPhone', 'deliveryAddress', 'notes'] as const;

/**
 * Turns whatever the order request threw into a CheckoutFailure. A request that never got an answer (offline,
 * timeout) is its own kind: the order may or may not have been placed, which the screen explains and resolves by
 * sending the same request again (the same idempotency key makes that safe).
 */
export function classifyCheckoutError(err: unknown): CheckoutFailure {
  if (!(err instanceof ApiError)) return { kind: 'network' };
  const body = err.body;
  const code = body?.code;
  if (err.status === 429) return { kind: 'rate' };
  if (err.status === 409 && code === 'PRICE_CHANGED') return { kind: 'price', subtotal: Number(body?.subtotal) };
  if (err.status === 409 && code === 'STOCK_CHANGED') return { kind: 'stock', items: (body?.items as Problem[]) ?? [] };
  if (err.status === 409 && code === 'ITEMS_UNAVAILABLE') return { kind: 'unavailable', items: (body?.items as Problem[]) ?? [] };
  if (err.status === 400) {
    const messages = ([] as unknown[]).concat(body?.message ?? []).map(String);
    const fields: Partial<Record<(typeof FIELDS)[number], true>> = {};
    for (const m of messages) for (const f of FIELDS) if (m.startsWith(f)) fields[f] = true;
    if (Object.keys(fields).length) return { kind: 'fields', fields };
    if (messages.some((m) => /cart is empty/i.test(m))) return { kind: 'empty' };
  }
  return { kind: 'server' };
}
