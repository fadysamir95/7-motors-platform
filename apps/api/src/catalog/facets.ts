import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** The most parts looked at for one vehicle: more than any model has today, and a hard stop for a huge catalog. */
const CAP = 5000;

export type FacetsQuery = { modelId: string; variantId?: string; year?: number };

/**
 * What a shopper can narrow a vehicle's parts by: the categories and brands that actually occur among the visible parts
 * of that vehicle (same compatibility rule as the public list), with how many parts each has. Counts ignore the other
 * filters on purpose, so choosing a category does not make the other categories disappear.
 */
export async function partFacets(prisma: PrismaService, q: FacetsQuery) {
  const where: Prisma.ProductWhereInput = {
    isActive: true,
    isPublished: true,
    compatibility: {
      some: {
        modelId: q.modelId,
        years: q.year || q.variantId ? { some: { year: q.year || undefined, variantId: q.variantId || undefined } } : undefined,
      },
    },
  };
  const rows = await prisma.product.findMany({ where, select: { categoryId: true, brand: true }, take: CAP });

  const perCategory = new Map<string, number>();
  const perBrand = new Map<string, number>();
  for (const r of rows) {
    if (r.categoryId) perCategory.set(r.categoryId, (perCategory.get(r.categoryId) ?? 0) + 1);
    const brand = r.brand?.trim();
    if (brand) perBrand.set(brand, (perBrand.get(brand) ?? 0) + 1);
  }

  const cats = perCategory.size
    ? await prisma.productCategory.findMany({
        where: { id: { in: [...perCategory.keys()] }, isActive: true },
        select: { id: true, sortOrder: true, slug: true, translations: { select: { locale: true, name: true } } },
      })
    : [];
  const categories = cats
    .map((c) => ({ id: c.id, slug: c.slug, sortOrder: c.sortOrder, translations: c.translations, count: perCategory.get(c.id) ?? 0 }))
    .sort((a, b) => a.sortOrder - b.sortOrder || b.count - a.count || a.slug.localeCompare(b.slug));
  const brands = [...perBrand].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { total: rows.length, categories, brands };
}
