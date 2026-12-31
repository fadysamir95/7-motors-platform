import { timingSafeEqual } from 'crypto';
import { ExecutionContext } from '@nestjs/common';

const MIN_KEY_LENGTH = 32;

/**
 * Who the global rate limit does not count. The website's server reads the catalog for every visitor from one address,
 * so it would share one visitor's allowance: it sends INTERNAL_API_KEY in `x-internal-key`. Reads only (GET), so the
 * limits on sign-in, checkout and the forms hold even if the key leaks. Without a key of 32+ characters nobody is skipped.
 */
export function skipRateLimit(context: ExecutionContext): boolean {
  if (process.env.RATE_LIMIT === 'off') return true;
  const key = process.env.INTERNAL_API_KEY ?? '';
  if (key.length < MIN_KEY_LENGTH) return false;
  const req = context.switchToHttp().getRequest<{ method: string; headers: Record<string, unknown> }>();
  const sent = req.headers['x-internal-key'];
  if (req.method !== 'GET' || typeof sent !== 'string') return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}
