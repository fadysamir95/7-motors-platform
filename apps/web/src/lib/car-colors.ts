import type { TranslationKey } from '@/lib/i18n';

/** The colors a seller can pick. The value is what the API stores (LISTING_COLORS in the API); the key is its label. */
export const CAR_COLORS: [string, TranslationKey][] = [
  ['white', 'carColorWhite'],
  ['black', 'carColorBlack'],
  ['silver', 'carColorSilver'],
  ['gray', 'carColorGray'],
  ['red', 'carColorRed'],
  ['blue', 'carColorBlue'],
  ['green', 'carColorGreen'],
  ['yellow', 'carColorYellow'],
  ['orange', 'carColorOrange'],
  ['brown', 'carColorBrown'],
  ['beige', 'carColorBeige'],
  ['gold', 'carColorGold'],
  ['other', 'carColorOther'],
];

export function colorKey(value: string | null | undefined): TranslationKey | null {
  return CAR_COLORS.find(([v]) => v === value)?.[1] ?? null;
}
