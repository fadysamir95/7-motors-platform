import { OrderStatus } from '@prisma/client';

/**
 * Allowed order status changes.
 *
 * The workflow is: CONFIRMED -> SHIPPED (that is the sale) -> DELIVERED (the shipping company handed it over) -> RETURNED,
 * or CONFIRMED -> CANCELLED before shipping. A branch pickup order skips shipping: CONFIRMED -> DELIVERED directly (the service
 * refuses a delivery order that was not shipped first, and shipping a pickup order).
 * PENDING_PAYMENT, PAID, PROCESSING, READY_FOR_PICKUP, REFUNDED and COMPLETED are older vocabulary: nothing moves
 * INTO them any more, but orders that already have them can still be moved on. CANCELLED, RETURNED and REFUNDED are final.
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  CONFIRMED: ['SHIPPED', 'DELIVERED', 'CANCELLED'],
  SHIPPED: ['DELIVERED', 'RETURNED'],
  CANCELLED: [],
  RETURNED: [],
  // older rows
  PENDING_PAYMENT: ['SHIPPED', 'CANCELLED'],
  PAID: ['SHIPPED', 'CANCELLED'],
  PROCESSING: ['SHIPPED', 'CANCELLED'],
  READY_FOR_PICKUP: ['SHIPPED', 'CANCELLED'],
  DELIVERED: ['RETURNED'],
  COMPLETED: ['RETURNED'],
  REFUNDED: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) => ORDER_TRANSITIONS[from].includes(to);

/** The statuses staff may ask for through the API. */
export const REQUESTABLE_STATUSES = ['SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURNED'] as const;

/** Orders still being handled (the admin Orders page). */
export const ACTIVE_STATUSES: readonly OrderStatus[] = ['CONFIRMED', 'PENDING_PAYMENT', 'PAID', 'PROCESSING', 'READY_FOR_PICKUP'];
/** Orders that count as sales (Sales History and revenue). A returned order is no longer one. */
export const SALE_STATUSES: readonly OrderStatus[] = ['SHIPPED', 'DELIVERED', 'COMPLETED'];

/** What a transition does to stock. */
export type StockEffect = 'consume' | 'release' | 'restock' | 'none';

/**
 * `stockHeld` says the order still has a reservation: shipping consumes it, cancelling releases it. An order without one
 * (an older paid order) is restocked when cancelled; any returned order goes back to stock. Each runs once because the
 * status (and the flag) are claimed in the same transaction.
 */
export function stockEffect(from: OrderStatus, to: OrderStatus, stockHeld: boolean): StockEffect {
  if (to === 'RETURNED') return 'restock';
  if (stockHeld) {
    if (to === 'SHIPPED' || to === 'DELIVERED') return 'consume';
    if (to === 'CANCELLED') return 'release';
    return 'none';
  }
  const stockTaken = from === 'PAID' || from === 'PROCESSING' || from === 'READY_FOR_PICKUP';
  return stockTaken && to === 'CANCELLED' ? 'restock' : 'none';
}
