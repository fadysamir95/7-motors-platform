/** Page and size from a query string, with the size capped so one request can never ask for the whole table. */
export function pageParams(page: unknown, limit: unknown, defaultLimit = 20) {
  const size = Math.min(Math.max(Math.floor(Number(limit)) || defaultLimit, 1), 100);
  const pageNo = Math.max(Math.floor(Number(page)) || 1, 1);
  return { page: pageNo, limit: size, skip: (pageNo - 1) * size, take: size };
}
