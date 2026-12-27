import type { TranslationKey } from '@/lib/i18n';

/**
 * What a seller says about a car's body. "Factory" (fully original) stands alone; the other three can be combined.
 * The API stores them in one string, comma-separated in this order (see LISTING_CONDITIONS in the API). Listings made
 * before this still hold Excellent / Good / Fair, so those words keep a label too.
 */
export const FACTORY = 'Factory';
export const CONDITION_OPTIONS: [string, TranslationKey][] = [
  [FACTORY, 'mkCondFactory'],
  ['ExteriorPaint', 'mkCondExteriorPaint'],
  ['InteriorPaint', 'mkCondInteriorPaint'],
  ['Accidents', 'mkCondAccidents'],
];

const LEGACY: Record<string, TranslationKey> = { excellent: 'mkCondExcellent', good: 'mkCondGood', fair: 'mkCondFair' };

/** The words inside a stored condition ("ExteriorPaint,Accidents" gives two). */
export const conditionParts = (value: string | null | undefined): string[] =>
  value ? value.split(',').map((p) => p.trim()).filter(Boolean) : [];

/** What the shopper reads for each part; a word nobody knows is shown as typed. */
export function conditionLabels(value: string | null | undefined, t: (key: TranslationKey) => string): string[] {
  return conditionParts(value).map((part) => {
    const key = CONDITION_OPTIONS.find(([v]) => v === part)?.[1] ?? LEGACY[part.toLowerCase()];
    return key ? t(key) : part;
  });
}

/** Ticks or unticks one choice in the form: "Factory" clears the others, any other choice clears "Factory". */
export function toggleCondition(current: string, flag: string): string {
  const list = conditionParts(current);
  if (flag === FACTORY) return list.includes(FACTORY) ? '' : FACTORY;
  const others = list.filter((p) => p !== FACTORY);
  const next = others.includes(flag) ? others.filter((p) => p !== flag) : [...others, flag];
  return CONDITION_OPTIONS.map(([v]) => v).filter((v) => next.includes(v)).join(',');
}
