import { OrderStatus } from '@prisma/client';
import { canTransition, ORDER_TRANSITIONS, stockEffect } from './order-state';

const ALL = Object.keys(ORDER_TRANSITIONS) as OrderStatus[];

describe('order state machine', () => {
  it('has no way out of CANCELLED or REFUNDED', () => {
    for (const to of ALL) {
      expect(canTransition('CANCELLED', to)).toBe(false);
      expect(canTransition('REFUNDED', to)).toBe(false);
    }
  });

  it('never allows a status to repeat or to move backwards in the flow', () => {
    for (const s of ALL) expect(canTransition(s, s)).toBe(false);
    expect(canTransition('PAID', 'PENDING_PAYMENT')).toBe(false);
    expect(canTransition('DELIVERED', 'PROCESSING')).toBe(false);
    expect(canTransition('SHIPPED', 'CANCELLED')).toBe(false);
  });

  it('only lets an unpaid order be paid or cancelled', () => {
    expect([...ORDER_TRANSITIONS.PENDING_PAYMENT].sort()).toEqual(['CANCELLED', 'PAID']);
  });

  it('only adjusts stock where goods have not left the shop', () => {
    expect(stockEffect('PENDING_PAYMENT', 'PAID')).toBe('consume');
    expect(stockEffect('PENDING_PAYMENT', 'CANCELLED')).toBe('release');
    for (const from of ['PAID', 'PROCESSING', 'READY_FOR_PICKUP'] as const) {
      expect(stockEffect(from, 'CANCELLED')).toBe('restock');
      expect(stockEffect(from, 'REFUNDED')).toBe('restock');
    }
    expect(stockEffect('SHIPPED', 'REFUNDED')).toBe('none');
    expect(stockEffect('DELIVERED', 'REFUNDED')).toBe('none');
    expect(stockEffect('PAID', 'PROCESSING')).toBe('none');
  });
});
