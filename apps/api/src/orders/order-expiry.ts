/** SystemSetting key: hours after which a confirmed order that nobody took up or paid is cancelled (0 = never). */
export const ORDER_EXPIRY_SETTING = 'orderExpiryHours';
export const DEFAULT_ORDER_EXPIRY_HOURS = 24;
export const MAX_ORDER_EXPIRY_HOURS = 24 * 60;

/** The stored value if it is a whole number of hours from 0 to 60 days, otherwise the default. 0 switches the job off. */
export function expiryHours(stored: unknown): number {
  return typeof stored === 'number' && Number.isInteger(stored) && stored >= 0 && stored <= MAX_ORDER_EXPIRY_HOURS ? stored : DEFAULT_ORDER_EXPIRY_HOURS;
}

export const expiryCutoff = (now: Date, hours: number) => new Date(now.getTime() - hours * 3_600_000);
