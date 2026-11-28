import { OrderStatus } from '@prisma/client';

/** Allowed order status changes. CANCELLED and REFUNDED are final. */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['PAID', 'CANCELLED'],
  PAID: ['PROCESSING', 'CANCELLED', 'REFUNDED'],
  PROCESSING: ['READY_FOR_PICKUP', 'SHIPPED', 'CANCELLED', 'REFUNDED'],
  READY_FOR_PICKUP: ['DELIVERED', 'CANCELLED', 'REFUNDED'],
  SHIPPED: ['DELIVERED', 'REFUNDED'],
  DELIVERED: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) => ORDER_TRANSITIONS[from].includes(to);

/** What a transition does to stock. `restock` only applies while the goods have not left the shop. */
export type StockEffect = 'consume' | 'release' | 'restock' | 'none';

export function stockEffect(from: OrderStatus, to: OrderStatus): StockEffect {
  if (from === 'PENDING_PAYMENT' && to === 'PAID') return 'consume';
  if (from === 'PENDING_PAYMENT' && to === 'CANCELLED') return 'release';
  const beforeShipping = from === 'PAID' || from === 'PROCESSING' || from === 'READY_FOR_PICKUP';
  if (beforeShipping && (to === 'CANCELLED' || to === 'REFUNDED')) return 'restock';
  return 'none';
}
