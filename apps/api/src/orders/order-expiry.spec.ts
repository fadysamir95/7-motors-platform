import { DEFAULT_ORDER_EXPIRY_HOURS, expiryCutoff, expiryHours, MAX_ORDER_EXPIRY_HOURS } from './order-expiry';

describe('order expiry setting', () => {
  it('uses a stored whole number of hours, 0 meaning off', () => {
    expect(expiryHours(6)).toBe(6);
    expect(expiryHours(0)).toBe(0);
    expect(expiryHours(MAX_ORDER_EXPIRY_HOURS)).toBe(MAX_ORDER_EXPIRY_HOURS);
  });

  it('falls back to the default for anything else', () => {
    for (const bad of [undefined, null, -1, 1.5, '12', NaN, Infinity, MAX_ORDER_EXPIRY_HOURS + 1, {}, [], true]) {
      expect([bad, expiryHours(bad)]).toEqual([bad, DEFAULT_ORDER_EXPIRY_HOURS]);
    }
  });

  it('puts the cutoff that many hours before now', () => {
    const now = new Date('2026-12-07T12:00:00Z');
    expect(expiryCutoff(now, 24).toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(expiryCutoff(now, 0).getTime()).toBe(now.getTime());
  });
});
