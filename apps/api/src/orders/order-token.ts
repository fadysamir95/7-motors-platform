import { createHmac, timingSafeEqual } from 'crypto';

/**
 * A guest has no account, so the confirmation link carries a token proving they placed the order. It is a keyed hash
 * of the order id (the key is derived from the server secret and used for nothing else), so nothing is stored and it
 * cannot be guessed or computed for another order without the secret.
 */
export function confirmationToken(orderId: string): string {
  const key = createHmac('sha256', process.env.JWT_SECRET as string).update('order-confirmation-v1').digest();
  return createHmac('sha256', key).update(orderId).digest('base64url');
}

export function confirmationTokenMatches(orderId: string, supplied: string | undefined): boolean {
  if (!supplied) return false;
  const expected = Buffer.from(confirmationToken(orderId));
  const given = Buffer.from(supplied);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
