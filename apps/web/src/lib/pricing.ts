/** A part's prices as the API returns them (Decimal values arrive as strings). */
export type Priced = { price: string | number; salePrice?: string | number | null };

/**
 * What one unit costs the customer: the sale price when it is above zero and below the price, otherwise the price.
 * The same rule as the API's checkout (apps/api/src/catalog/pricing.ts); the server is the one that charges.
 */
export function unitPrice(p: Priced): number {
  const base = Number(p.price);
  const sale = p.salePrice === null || p.salePrice === undefined ? NaN : Number(p.salePrice);
  return sale > 0 && sale < base ? sale : base;
}

/** The discount as a whole percent (at least 1), or null when the part is not on sale. */
export function discountPercent(p: Priced): number | null {
  const base = Number(p.price);
  const now = unitPrice(p);
  return now < base ? Math.max(1, Math.round((1 - now / base) * 100)) : null;
}
