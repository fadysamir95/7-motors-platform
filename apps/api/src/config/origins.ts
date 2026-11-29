/**
 * The website addresses the API accepts requests from (CORS): FRONTEND_URL, one address or several separated by commas.
 * It is always an explicit list: there is no wildcard, and an address that is not listed is refused.
 */
export function parseOrigins(value: string | undefined, fallback = 'http://localhost:3000'): string[] {
  const list = (value ?? '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => /^https?:\/\/[^\s*]+$/i.test(o));
  return list.length ? [...new Set(list)] : [fallback];
}
