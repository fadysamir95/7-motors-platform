import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import { effectivePrice } from '../src/catalog/pricing';

type Headers = Record<string, string>;

/**
 * A valid checkout body for the cart the caller currently has: the contact details, a fresh idempotency key and the
 * products total the customer "reviewed", read from GET /cart exactly as the storefront does. Pass `over` to change
 * or add any field (or to break one on purpose).
 */
export async function checkoutBody(server: unknown, headers: Headers, over: Record<string, unknown> = {}) {
  const cart = await request(server as never).get('/cart').set(headers);
  const items: { quantity: number; product: { price: string; salePrice?: string | null } }[] = cart.body?.items ?? [];
  const subtotal = items.reduce((sum, i) => sum.plus(effectivePrice(i.product.price, i.product.salePrice).times(i.quantity)), new Prisma.Decimal(0));
  return {
    paymentMethod: 'CASH',
    fulfillmentMethod: 'PICKUP',
    guestName: 'Test Buyer',
    guestPhone: '01000000000',
    idempotencyKey: randomUUID(),
    expectedSubtotal: subtotal.toString(),
    ...over,
  };
}

/** POST /orders/checkout with a complete, valid body (see checkoutBody). */
export async function placeCheckout(server: unknown, headers: Headers, over: Record<string, unknown> = {}) {
  return request(server as never).post('/orders/checkout').set(headers).send(await checkoutBody(server, headers, over));
}
