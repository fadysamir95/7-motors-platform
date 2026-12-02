import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Part search that forgives how people type.
 *  - Words are matched in any order: every word must appear somewhere in the name, the part numbers, the brand or a
 *    vehicle model the part fits.
 *  - Part numbers match however they are written ("7700 274 177", "7700-274-177", "7700274177").
 *  - Arabic spelling variants count as the same letter (أ إ آ ا, ة ه, ى ي, ؤ و, ئ ي), diacritics are ignored, and
 *    Arabic-Indic digits equal ordinary digits.
 * Results come back best first: an exact part number, then a part number that contains the text, then a name that
 * has the words together, then the rest.
 */

/** Letters and digits that are written differently but mean the same, as pairs the database and this file share. */
const FROM = 'أإآٱةىؤئ٠١٢٣٤٥٦٧٨٩';
const TO = 'ااااهيوي0123456789';
const DIACRITICS = /[ً-ٰٟـ]/g;

/** Lower case, no diacritics, one spelling per Arabic letter and ordinary digits. */
export function normalizeText(text: string): string {
  let out = text.toLowerCase().replace(DIACRITICS, '');
  for (let i = 0; i < FROM.length; i++) out = out.split(FROM[i]).join(TO[i]);
  return out;
}

/** The words of a search, normalised. Punctuation separates words. At most six are used. */
export function searchTerms(search: string): string[] {
  const words = normalizeText(search).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return [...new Set(words)].slice(0, 6);
}

/** Only letters and digits, for comparing part numbers written with different separators. */
export const codeKey = (text: string) => normalizeText(text).replace(/[^a-z0-9]/g, '');

// The same normalisation, done by the database on the stored values.
const NAME = Prisma.raw(`translate(regexp_replace(lower(tr."name"), '[ً-ٰٟـ]', '', 'g'), '${FROM}', '${TO}')`);
/** The same normalisation for any text column (used for the brand and the vehicle model names). */
export const normalized = (expr: string) => Prisma.raw(`translate(regexp_replace(lower(coalesce(${expr}, '')), '[ً-ٰٟـ]', '', 'g'), '${FROM}', '${TO}')`);
const BRAND = normalized('p."brand"');
const MODEL_NAME = normalized('m."name"');
const strip = (column: string) => Prisma.raw(`regexp_replace(lower(coalesce(p."${column}", '')), '[^a-z0-9]', '', 'g')`);
const CODES = [strip('sku'), strip('partCode'), strip('oemReference')];

/** The most results ranked at once; a search that matches more than this is too vague to page through anyway. */
const CAP = 500;

/**
 * The ids of products matching `search`, best match first. `null` means the text has no usable words, so the caller
 * should not filter by it. Visibility (active, published) and every other filter stay with the caller.
 */
export async function rankedProductIds(prisma: PrismaService, search: string): Promise<string[] | null> {
  const terms = searchTerms(search);
  if (terms.length === 0) return null;

  const phrase = `%${terms.join(' ')}%`;
  // The whole text read as one part number, with its separators removed: "WIPE-123-B" is "wipe123b".
  // It only counts when every word could be part of a part number: an Arabic word cannot, and dropping it would widen the search.
  const whole = terms.every((t) => /^[a-z0-9]+$/.test(t)) ? terms.join('') : '';

  const conditions = terms.map((term) => {
    const like = `%${term}%`;
    const asCode = codeKey(term);
    const options: Prisma.Sql[] = [Prisma.sql`EXISTS (SELECT 1 FROM "ProductTranslation" tr WHERE tr."productId" = p."id" AND ${NAME} LIKE ${like})`];
    // The brand, and the vehicles the part fits ("logan" finds parts compatible with a Logan).
    options.push(Prisma.sql`${BRAND} LIKE ${like}`);
    options.push(Prisma.sql`EXISTS (SELECT 1 FROM "ProductVehicleCompatibility" c JOIN "VehicleModel" m ON m."id" = c."modelId" WHERE c."productId" = p."id" AND ${MODEL_NAME} LIKE ${like})`);
    if (asCode.length >= 2) for (const code of CODES) options.push(Prisma.sql`${code} LIKE ${`%${asCode}%`}`);
    return Prisma.sql`(${Prisma.join(options, ' OR ')})`;
  });

  const rank =
    whole.length >= 3
      ? Prisma.sql`CASE
          WHEN ${CODES[0]} = ${whole} OR ${CODES[1]} = ${whole} OR ${CODES[2]} = ${whole} THEN 0
          WHEN ${CODES[0]} LIKE ${`%${whole}%`} OR ${CODES[1]} LIKE ${`%${whole}%`} OR ${CODES[2]} LIKE ${`%${whole}%`} THEN 1
          WHEN EXISTS (SELECT 1 FROM "ProductTranslation" tr WHERE tr."productId" = p."id" AND ${NAME} LIKE ${phrase}) THEN 2
          ELSE 3 END`
      : Prisma.sql`CASE WHEN EXISTS (SELECT 1 FROM "ProductTranslation" tr WHERE tr."productId" = p."id" AND ${NAME} LIKE ${phrase}) THEN 2 ELSE 3 END`;

  // Every word is somewhere in the part, or the whole text is (part of) one of its part numbers.
  const everyWord = Prisma.sql`(${Prisma.join(conditions, ' AND ')})`;
  const matches =
    whole.length >= 3 ? Prisma.sql`(${everyWord} OR ${Prisma.join(CODES.map((code) => Prisma.sql`${code} LIKE ${`%${whole}%`}`), ' OR ')})` : everyWord;

  const rows = await prisma.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT p."id" FROM "Product" p WHERE ${matches} ORDER BY ${rank}, p."createdAt" DESC LIMIT ${CAP}`,
  );
  return rows.map((r) => r.id);
}
