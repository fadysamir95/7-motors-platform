type Translation = { locale: string; name: string };

/**
 * A part's name as the store shows it: always the Arabic one, whatever language the site is in. If a part somehow has
 * no Arabic name (older data) the name it does have is used, and the SKU as the last resort.
 */
export function partName(translations: Translation[] | null | undefined, sku = ''): string {
  return translations?.find((t) => t.locale === 'ar')?.name?.trim() || translations?.find((t) => t.name?.trim())?.name.trim() || sku;
}

/** The optional English name, or null when there is none (or it is the very same text as the name shown). */
export function englishName(translations: Translation[] | null | undefined): string | null {
  const en = translations?.find((t) => t.locale === 'en')?.name?.trim();
  return en && en !== partName(translations) ? en : null;
}
