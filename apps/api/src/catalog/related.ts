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

/** Candidates considered per source: enough to fill a few cards after the unavailable ones are dropped. */
const POOL = 40;

const available = (p: { inventory: { stock: number; reserved: number } | null }) => (p.inventory ? p.inventory.stock - p.inventory.reserved > 0 : false);

/** Parts sold per product (paid orders only), for ranking. */
async function unitsSold(prisma: PrismaService, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.$queryRaw<{ id: string; units: number }[]>(Prisma.sql`
    SELECT oi."productId" AS id, SUM(oi."quantity")::int AS units
    FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId"
    WHERE ${saleStatus('o')} AND oi."productId" IN (${Prisma.join(ids)})
    GROUP BY oi."productId"`);
  return new Map(rows.map((r) => [r.id, r.units]));
}

/**
 * Parts a customer may also need next to `ids` (the part being viewed, or everything in the cart).
 *  1. Parts bought in the same paid order as any of them, most often first: what other customers actually combine.
 *  2. If that is not enough: parts from other categories that fit the same vehicles, best sellers first.
 * Only parts a shopper can buy now (active, published, in stock) are returned, never the ones in `ids`.
 */
export async function relatedProducts(prisma: PrismaService, ids: string[], limit: number) {
  const seeds = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, categoryId: true, compatibility: { select: { modelId: true } } } });
  if (seeds.length === 0) return [];
  const exclude = new Set(ids);
  const visible = { isActive: true, isPublished: true } as const;

  const together = await prisma.$queryRaw<{ id: string; together: number }[]>(Prisma.sql`
    SELECT oi2."productId" AS id, COUNT(DISTINCT oi2."orderId")::int AS together
    FROM "OrderItem" oi1
    JOIN "Order" o ON o."id" = oi1."orderId" AND ${saleStatus('o')}
    JOIN "OrderItem" oi2 ON oi2."orderId" = oi1."orderId"
    WHERE oi1."productId" IN (${Prisma.join(ids)}) AND oi2."productId" NOT IN (${Prisma.join(ids)})
    GROUP BY oi2."productId"
    ORDER BY together DESC, oi2."productId"
    LIMIT ${POOL}`);
  const picked: Awaited<ReturnType<typeof prisma.product.findMany<{ include: typeof include }>>> = [];
  if (together.length) {
    const rows = await prisma.product.findMany({ where: { id: { in: together.map((t) => t.id) }, ...visible }, include });
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const t of together) {
      const p = byId.get(t.id);
      if (p && available(p)) picked.push(p);
      if (picked.length >= limit) return picked;
    }
  }

  const modelIds = [...new Set(seeds.flatMap((s) => s.compatibility.map((c) => c.modelId)))];
  if (modelIds.length === 0) return picked;
  const categoryIds = [...new Set(seeds.map((s) => s.categoryId).filter((c): c is string => Boolean(c)))];
  const taken = new Set([...exclude, ...picked.map((p) => p.id)]);
  const pool = await prisma.product.findMany({
    where: {
      ...visible,
      id: { notIn: [...taken] },
      ...(categoryIds.length ? { OR: [{ categoryId: null }, { categoryId: { notIn: categoryIds } }] } : {}),
      compatibility: { some: { modelId: { in: modelIds } } },
      inventory: { is: { stock: { gt: 0 } } },
    },
    include,
    orderBy: { createdAt: 'desc' },
    take: POOL,
  });
  const sold = await unitsSold(prisma, pool.map((p) => p.id));
  const ranked = pool.filter(available).sort((a, b) => (sold.get(b.id) ?? 0) - (sold.get(a.id) ?? 0));
  return [...picked, ...ranked].slice(0, limit);
}
