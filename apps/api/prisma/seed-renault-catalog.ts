/**
 * Adds the Renault catalog from the business spec. Additive and idempotent: rows are matched by slug (models)
 * or by name (engine types), nothing is deleted, hidden or renamed, and no photos are created
 * (staff upload the five photos in the admin page). Run from apps/api: npx ts-node prisma/seed-renault-catalog.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

type Years = { yearFrom: number | null; yearTo: number | null };
const y = (yearFrom: number | null, yearTo: number | null = null): Years => ({ yearFrom, yearTo });

async function model(slug: string, name: string, years: Years, sortOrder: number, parentSlug?: string) {
  const parentId = parentSlug ? (await prisma.vehicleModel.findUniqueOrThrow({ where: { slug: parentSlug } })).id : undefined;
  return prisma.vehicleModel.upsert({
    where: { slug },
    update: { name, ...years, ...(parentId ? { parentId } : {}) },
    create: { slug, name, ...years, sortOrder, isActive: true, ...(parentId ? { parentId } : {}) },
  });
}

async function engine(name: string, capacity: string) {
  return prisma.engineType.upsert({ where: { name }, update: {}, create: { name, capacity } });
}

async function generation(modelId: string, name: string, startYear: number, endYear: number | null) {
  const found = await prisma.vehicleGeneration.findFirst({ where: { modelId, name } });
  if (found) return found;
  return prisma.vehicleGeneration.create({ data: { modelId, name, startYear, endYear } });
}

async function variant(modelId: string, engineTypeId: string, generationId: string | null) {
  const found = await prisma.vehicleVariant.findFirst({ where: { modelId, engineTypeId, generationId } });
  return found ?? prisma.vehicleVariant.create({ data: { modelId, engineTypeId, generationId } });
}

async function main() {
  // Existing models: only production years are filled in (names and parts are untouched).
  await model('megane-2', 'Renault Megane 2', y(2004, 2009), 0);
  await model('megane-3', 'Renault Megane 3', y(2010, 2013), 0);
  await model('megane-4', 'Renault Megane 4', y(2017, null), 0);
  await model('lodgy', 'Renault Lodgy', y(2017, 2019), 0);

  // New under Megane.
  await model('megane-play', 'Renault Megane Play', y(2014, 2017), 0, 'megane');

  // Megane IV: engine capacity is a variant of the same version; its years live on the variant's generation row.
  const m4 = await prisma.vehicleModel.findUniqueOrThrow({ where: { slug: 'megane-4' } });
  for (const [label, from, to] of [['1200 CC', 2017, 2020], ['1600 CC', 2017, null], ['1300 CC', 2021, null]] as const) {
    const eng = await engine(label, label.split(' ')[0]);
    const gen = await generation(m4.id, label, from, to);
    await variant(m4.id, eng.id, gen.id);
  }

  // Parts already linked to Megane IV become linked to each engine, for that engine's production years ("present" = this year).
  const m4Variants = await prisma.vehicleVariant.findMany({ where: { modelId: m4.id, generationId: { not: null } }, include: { generation: true } });
  const m4Links = await prisma.productVehicleCompatibility.findMany({ where: { modelId: m4.id } });
  const thisYear = new Date().getFullYear();
  for (const link of m4Links) {
    const data = m4Variants.flatMap((v) => {
      const from = v.generation!.startYear;
      const to = v.generation!.endYear ?? thisYear;
      return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ compatibilityId: link.id, year: from + i, variantId: v.id }));
    });
    await prisma.productCompatibilityYear.createMany({ data, skipDuplicates: true });
  }

  // Captur: engine variants only. The spec gives no production years, so none are stored.
  const captur = await prisma.vehicleModel.findUniqueOrThrow({ where: { slug: 'captur' } });
  for (const [label, cap] of [['1200 CC TCe', '1200'], ['1600 CC', '1600']] as const) {
    const eng = await engine(label, cap);
    await variant(captur.id, eng.id, null);
  }
  // Parts already linked to Captur become linked to each engine for the years they already had (no years are invented).
  const capturVariants = await prisma.vehicleVariant.findMany({ where: { modelId: captur.id, generationId: null } });
  const capturLinks = await prisma.productVehicleCompatibility.findMany({ where: { modelId: captur.id }, include: { years: { where: { variantId: null } } } });
  for (const link of capturLinks) {
    const data = capturVariants.flatMap((v) => link.years.map((r) => ({ compatibilityId: link.id, year: r.year, variantId: v.id })));
    await prisma.productCompatibilityYear.createMany({ data, skipDuplicates: true });
  }

  // Stepway (was listed as Sandero Stepway): its own model with three versions.
  await model('sandero-stepway', 'Renault Stepway', y(null), 100);
  await model('sandero-stepway-2008-2013', 'Renault Stepway 2008-2013', y(2008, 2013), 0, 'sandero-stepway');
  await model('sandero-stepway-2014-2017', 'Renault Stepway 2014-2017 (Phase 1)', y(2014, 2017), 1, 'sandero-stepway');
  await model('sandero-stepway-2018-2022', 'Renault Stepway 2018-2022 (Phase 2 / Facelift)', y(2018, 2022), 2, 'sandero-stepway');

  // Versions of models that already have parts. Each version receives the parent's existing part links (and only
  // the parent's saved years that fall inside the version's production years), so no part disappears from browsing.
  const versions: Record<string, [string, string, number, number | null][]> = {
    fluence: [['2010-2013', 'Renault Fluence 2010-2013', 2010, 2013], ['2014-2017', 'Renault Fluence 2014-2017', 2014, 2017]],
    sandero: [
      ['2008-2013', 'Renault Sandero 2008-2013', 2008, 2013],
      ['2014-2017', 'Renault Sandero 2014-2017 (Phase 1)', 2014, 2017],
      ['2018-2022', 'Renault Sandero 2018-2022 (Phase 2 / Facelift)', 2018, 2022],
    ],
    duster: [
      ['2011-2014', 'Renault Duster 2011-2014', 2011, 2014],
      ['2014-2018', 'Renault Duster 2014-2018', 2014, 2018],
      ['2018-2021', 'Renault Duster 2018-2021', 2018, 2021],
      ['2022-2024', 'Renault Duster 2022-2024 (Facelift)', 2022, 2024],
      ['2025-present', 'Renault Duster 2025-Present (Duster 3)', 2025, null],
    ],
    lodgy: [['2017-2019', 'Renault Lodgy 2017-2019', 2017, 2019]],
    kadjar: [['2016-2018', 'Renault Kadjar 2016-2018', 2016, 2018], ['2019-2022', 'Renault Kadjar 2019-2022', 2019, 2022]],
  };
  for (const [parentSlug, list] of Object.entries(versions)) {
    const parent = await prisma.vehicleModel.findUniqueOrThrow({ where: { slug: parentSlug } });
    const links = await prisma.productVehicleCompatibility.findMany({ where: { modelId: parent.id }, include: { years: true } });
    for (let i = 0; i < list.length; i++) {
      const [suffix, name, from, to] = list[i];
      const child = await model(`${parentSlug}-${suffix}`, name, y(from, to), i, parentSlug);
      for (const link of links) {
        const copy = await prisma.productVehicleCompatibility.upsert({
          where: { productId_modelId: { productId: link.productId, modelId: child.id } },
          update: {},
          create: { productId: link.productId, modelId: child.id },
        });
        const years = link.years.filter((r) => r.year >= from && (to === null || r.year <= to));
        // A null variantId is not seen as a duplicate by the unique index, so only fill a link that has no years yet.
        if ((await prisma.productCompatibilityYear.count({ where: { compatibilityId: copy.id } })) === 0) {
          await prisma.productCompatibilityYear.createMany({
            data: years.map((r) => ({ compatibilityId: copy.id, year: r.year, variantId: r.variantId })),
          });
        }
      }
    }
  }

  // Single-version models: the model plus one version card with its production years (these have no parts yet).
  const single: [string, string, Years, number][] = [
    ['taliant', 'Renault Taliant', y(2024, null), 101],
    ['kardian', 'Renault Kardian', y(2025, null), 102],
    ['austral', 'Renault Austral', y(2023, 2026), 103],
    ['boreal', 'Renault Boreal', y(2026, null), 104],
  ];
  for (const [slug, name, years, order] of single) {
    await model(slug, name, years, order);
    const label = `${years.yearFrom}-${years.yearTo ?? 'present'}`;
    await model(`${slug}-${label}`, `${name} ${years.yearFrom}-${years.yearTo ?? 'Present'}`, years, 0, slug);
  }
}

main()
  .then(() => console.log('Renault catalog added.'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
