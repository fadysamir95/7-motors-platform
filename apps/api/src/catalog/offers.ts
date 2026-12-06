import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { cardInclude } from './featured';

export type OfferSort = 'discount' | 'price';

/**
 * Parts on sale: visible parts with a valid sale price (above zero and below the price, the same rule as
 * `effectivePrice`, so a stored sale price that is no longer valid is not an offer). Parts that can be bought come first;
 * then the biggest discount in percent (or the lowest sale price). The percent is decided here, never by the browser.
 */
export async function offerProducts(prisma: PrismaService, sort: OfferSort, page: number, limit: number) {
  const valid = Prisma.sql`p."isActive" = true AND p."isPublished" = true AND p."salePrice" > 0 AND p."salePrice" < p."price"`;
  const inStock = Prisma.sql`(COALESCE(i."stock" - i."reserved", 0) > 0)`;
  const order =
    sort === 'price'
      ? Prisma.sql`${inStock} DESC, p."salePrice" ASC, p."id" ASC`
      : Prisma.sql`${inStock} DESC, ((p."price" - p."salePrice") / p."price") DESC, p."id" ASC`;
  const [rows, count] = await Promise.all([
    prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT p."id" FROM "Product" p LEFT JOIN "Inventory" i ON i."productId" = p."id"
      WHERE ${valid} ORDER BY ${order} LIMIT ${limit} OFFSET ${(page - 1) * limit}`),
    prisma.$queryRaw<{ n: number }[]>(Prisma.sql`SELECT COUNT(*)::int AS n FROM "Product" p WHERE ${valid}`),
  ]);
  const total = count[0]?.n ?? 0;
  const products = rows.length ? await prisma.product.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: cardInclude }) : [];
  const byId = new Map(products.map((p) => [p.id, p]));
  const items = rows.map((r) => byId.get(r.id)).filter((p): p is NonNullable<typeof p> => p !== undefined);
  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
}
