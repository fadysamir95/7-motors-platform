import { ConflictException } from '@nestjs/common';

/**
 * Checkout refusals the browser can act on. Each carries a machine-readable `code` and the facts the screen needs
 * (what changed and to what), so the customer is told exactly what to review instead of "something went wrong".
 */
export type CheckoutConflictBody =
  | { code: 'PRICE_CHANGED'; subtotal: string; items: { productId: string; sku: string; unitPrice: string }[] }
  | { code: 'STOCK_CHANGED'; items: { productId: string; sku: string; requested: number; available: number }[] }
  | { code: 'ITEMS_UNAVAILABLE'; items: { productId: string; sku: string }[] }
  | { code: 'IDEMPOTENCY_KEY_REUSED' };

const MESSAGES: Record<CheckoutConflictBody['code'], string> = {
  PRICE_CHANGED: 'Prices changed since you reviewed your order. Please review the new total.',
  STOCK_CHANGED: 'Some parts are no longer available in the quantity you chose.',
  ITEMS_UNAVAILABLE: 'Some parts in your cart are no longer on sale.',
  IDEMPOTENCY_KEY_REUSED: 'This order request belongs to someone else.',
};

export class CheckoutConflict extends ConflictException {
  constructor(body: CheckoutConflictBody) {
    super({ statusCode: 409, error: 'Conflict', message: MESSAGES[body.code], ...body });
  }
}
