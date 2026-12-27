/** The words staff can put in the message to a customer who offered a car; each is replaced by the listing's own detail. */
export const SELLER_PLACEHOLDERS = ['{الاسم}', '{السيارة}', '{السنة}', '{السعر}'] as const;

/** Fills the saved seller message with one listing's seller name, car, year and asking price. Nothing else is added. */
export function fillSellerTemplate(
  template: string,
  l: { sellerName?: string | null; modelName?: string | null; year: number | string; price: string | number },
  money: (v: string | number) => string,
): string {
  const values: Record<string, string> = {
    '{الاسم}': l.sellerName?.trim() || 'العميل',
    '{السيارة}': (l.modelName ?? '').replace(/^Renault\s+/i, '').trim() || 'سيارتك',
    '{السنة}': String(l.year),
    '{السعر}': money(l.price),
  };
  return template.replace(/\{(الاسم|السيارة|السنة|السعر)\}/g, (m) => values[m]);
}
