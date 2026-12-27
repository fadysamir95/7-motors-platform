/**
 * Adds the part categories the shop asked for after the first seed: gearbox (فتيس) and bodies (هياكل).
 *
 * - Additive and idempotent: a category is looked up by slug, an existing one (and its names) is never changed.
 * - Nothing is deleted or renamed. Run it again any time; it only fills what is missing.
 * - Run on every database that should offer them (the same two entries are in seed.ts for a fresh database).
 *
 * Run: cd apps/api && npx ts-node prisma/seed-categories.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const EXTRA_CATEGORIES = [
  { slug: 'gearbox', ar: 'فتيس', en: 'Gearbox' },
  { slug: 'bodywork', ar: 'هياكل', en: 'Bodies & chassis' },
];

async function main() {
  let created = 0;
  for (const c of EXTRA_CATEGORIES) {
    const existing = await prisma.productCategory.findUnique({ where: { slug: c.slug }, select: { id: true } });
    const cat = existing ?? (await prisma.productCategory.create({ data: { slug: c.slug, isActive: true }, select: { id: true } }));
    if (!existing) created++;
    for (const [locale, name] of [['ar', c.ar], ['en', c.en]] as const) {
      await prisma.productCategoryTranslation.upsert({
        where: { categoryId_locale: { categoryId: cat.id, locale } },
        update: {},
        create: { categoryId: cat.id, locale, name },
      });
    }
  }
  console.log(`Categories: ${created} created, ${EXTRA_CATEGORIES.length - created} already present.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
