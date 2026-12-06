import { Prisma } from '@prisma/client';
import { COMPATIBILITY_INCLUDE } from './compat-include';
import { PrismaService } from '../prisma/prisma.service';
import { saleStatus } from '../orders/revenue';

/** What a card needs: the same shape as the public product list. */
const include = {
  translations: true,
  images: { orderBy: { sortOrder: 'asc' } },
  inventory: true,
  compatibility: { include: COMPATIBILITY_INCLUDE },
} satisfies Prisma.ProductInclude;

/** Candidates read before the unavailable ones are dropped. */
const POOL = 40;

const visible = { isActive: true, isPublished: true } as const;
const available = (p: { inventory: { stock: number; reserved: number } | null }) => (p.inventory ? p.inventory.stock - p.inventory.reserved > 0 : false);

export type FeaturedKind = 'bestsellers' | 'new';

/**
 * Parts for the home page. `new`: the latest published parts a shopper can buy now. `bestsellers`: the parts sold in
 * most units (shipped orders only, returns and cancellations do not count, the same definition as revenue), only
 * those that can still be bought; fewer than `limit` is fine, nothing is padded in.
 */
export async function featuredProducts(prisma: PrismaService, kind: FeaturedKind, limit: number) {
  if (kind === 'new') {
    const rows = await prisma.product.findMany({
      where: { ...visible, inventory: { is: { stock: { gt: 0 } } } },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: POOL,
    });
    return rows.filter(available).slice(0, limit);
  }

  const sold = await prisma.$queryRaw<{ id: string; units: number }[]>(Prisma.sql`
    SELECT oi."productId" AS id, SUM(oi."quantity")::int AS units
    FROM "OrderItem" oi
    JOIN "Order" o ON o."id" = oi."orderId" AND ${saleStatus('o')}
    JOIN "Product" p ON p."id" = oi."productId" AND p."isActive" = true AND p."isPublished" = true
    GROUP BY oi."productId"
    ORDER BY units DESC, oi."productId"
    LIMIT ${POOL}`);
  if (sold.length === 0) return [];
  const rows = await prisma.product.findMany({ where: { id: { in: sold.map((s) => s.id) }, ...visible }, include });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return sold
    .map((s) => byId.get(s.id))
    .filter((p): p is NonNullable<typeof p> => p !== undefined && available(p))
    .slice(0, limit);
}
