/**
 * One-off data fix: a vehicle version that has production years (yearFrom, optional yearTo) should have its parts
 * linked for exactly those years, not the old default 2010-today. For every such version without engines, each part
 * link gets one year row per production year (today's year when yearTo is empty); for versions with engines, the
 * leftover year rows without an engine are removed (the engine rows carry the years). Engine rows are never touched.
 *
 * Dry run by default (prints what would change). Run from apps/api:
 *   npx ts-node prisma/normalize-compat-years.ts            (dry run)
 *   npx ts-node prisma/normalize-compat-years.ts --apply
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

async function main() {
  const thisYear = new Date().getFullYear();
  const models = await prisma.vehicleModel.findMany({ where: { yearFrom: { not: null } }, include: { variants: { select: { id: true, engineTypeId: true } } } });
  let links = 0;
  let removed = 0;
  let added = 0;

  for (const m of models) {
    const hasEngines = m.variants.some((v) => v.engineTypeId);
    const wanted = hasEngines ? [] : Array.from({ length: Math.max(0, (m.yearTo ?? thisYear) - m.yearFrom! + 1) }, (_, i) => m.yearFrom! + i);
    const compat = await prisma.productVehicleCompatibility.findMany({ where: { modelId: m.id }, include: { years: { where: { variantId: null } } } });
    let mRemoved = 0;
    let mAdded = 0;
    const plans = compat.map((c) => {
      const have = new Set(c.years.map((y) => y.year));
      const toDelete = c.years.filter((y) => !wanted.includes(y.year)).map((y) => y.id);
      const toAdd = wanted.filter((y) => !have.has(y));
      mRemoved += toDelete.length;
      mAdded += toAdd.length;
      return { id: c.id, toDelete, toAdd };
    });
    if (!mRemoved && !mAdded) continue;
    links += plans.length;
    removed += mRemoved;
    added += mAdded;
    console.log(`${m.slug} (${m.yearFrom}-${m.yearTo ?? 'present'}${hasEngines ? ', engines' : ''}): ${plans.length} part links, -${mRemoved} +${mAdded} year rows`);
    if (!apply) continue;
    await prisma.$transaction(async (tx) => {
      for (const p of plans) {
        if (p.toDelete.length) await tx.productCompatibilityYear.deleteMany({ where: { id: { in: p.toDelete } } });
        if (p.toAdd.length) await tx.productCompatibilityYear.createMany({ data: p.toAdd.map((year) => ({ compatibilityId: p.id, year, variantId: null })) });
      }
    });
  }
  console.log(`${apply ? 'Applied' : 'Dry run'}: ${links} part links, ${removed} year rows removed, ${added} added.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
