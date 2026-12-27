import { OrderStatus } from '@prisma/client';
import { ACTIVE_STATUSES, canTransition, ORDER_TRANSITIONS, SALE_STATUSES, stockEffect } from './order-state';

const ALL = Object.keys(ORDER_TRANSITIONS) as OrderStatus[];
const OLDER: OrderStatus[] = ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'READY_FOR_PICKUP', 'REFUNDED', 'COMPLETED'];

describe('order state machine', () => {
  it('has no way out of CANCELLED, RETURNED or REFUNDED', () => {
    for (const from of ['CANCELLED', 'RETURNED', 'REFUNDED'] as const) for (const to of ALL) expect(canTransition(from, to)).toBe(false);
  });

  it('never repeats a status', () => {
    for (const s of ALL) expect(canTransition(s, s)).toBe(false);
  });

  it('lets a confirmed order be shipped, delivered (pickup) or cancelled, nothing else', () => {
    expect([...ORDER_TRANSITIONS.CONFIRMED].sort()).toEqual(['CANCELLED', 'DELIVERED', 'SHIPPED']);
  });

  it('cannot cancel a shipped order, ship a cancelled one, or return one that never shipped', () => {
    expect(canTransition('SHIPPED', 'CANCELLED')).toBe(false);
    expect(canTransition('CANCELLED', 'SHIPPED')).toBe(false);
    expect(canTransition('CONFIRMED', 'RETURNED')).toBe(false);
    expect(canTransition('CANCELLED', 'RETURNED')).toBe(false);
    expect([...ORDER_TRANSITIONS.SHIPPED].sort()).toEqual(['DELIVERED', 'RETURNED']);
    expect(ORDER_TRANSITIONS.DELIVERED).toEqual(['RETURNED']);
  });

  it('never moves into the older statuses', () => {
    for (const from of ALL) for (const to of OLDER) expect(canTransition(from, to)).toBe(false);
  });

  it('keeps active orders and sales apart, and a returned or cancelled order is neither', () => {
    for (const s of ACTIVE_STATUSES) expect(SALE_STATUSES).not.toContain(s);
    for (const s of ['CANCELLED', 'RETURNED'] as const) {
      expect(ACTIVE_STATUSES).not.toContain(s);
      expect(SALE_STATUSES).not.toContain(s);
    }
    expect(SALE_STATUSES).toContain('SHIPPED');
  });

  it('decides stock by whether the order still holds a reservation', () => {
    expect(stockEffect('CONFIRMED', 'SHIPPED', true)).toBe('consume');
    expect(stockEffect('CONFIRMED', 'CANCELLED', true)).toBe('release');
    expect(stockEffect('CONFIRMED', 'DELIVERED', true)).toBe('consume'); // pickup handed over directly
    expect(stockEffect('SHIPPED', 'DELIVERED', false)).toBe('none'); // already consumed when shipped
  });

  it('never takes stock twice: without a reservation shipping does nothing', () => {
    expect(stockEffect('PAID', 'SHIPPED', false)).toBe('none');
    expect(stockEffect('CONFIRMED', 'SHIPPED', false)).toBe('none');
    expect(stockEffect('CONFIRMED', 'CANCELLED', false)).toBe('none');
  });

  it('puts a returned order back in stock, and an older paid order cancelled before shipping', () => {
    expect(stockEffect('SHIPPED', 'RETURNED', false)).toBe('restock');
    for (const from of ['PAID', 'PROCESSING', 'READY_FOR_PICKUP'] as const) expect(stockEffect(from, 'CANCELLED', false)).toBe('restock');
  });
});
