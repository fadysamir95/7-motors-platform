import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/** The shop's days are Cairo days: an order at 00:30 in Cairo belongs to that day, not to the UTC day before. */
const TZ = 'Africa/Cairo';
const MAX_DAYS = 366;
const DAY_MS = 86_400_000;

/** The Cairo calendar date of a timestamp column (stored as UTC), as an SQL expression. */
const cairoDay = (column: string) => Prisma.raw(`((${column} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')::date`);

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const todayInCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const parseDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || isoDay(d) !== s ? null : d;
};

type Totals = { revenue: Prisma.Decimal; orders: number; units: number };

const percent = (now: Prisma.Decimal, before: Prisma.Decimal): number | null =>
  before.isZero() ? null : Math.round(now.minus(before).div(before).times(1000).toNumber()) / 10;

/**
 * Sales figures for the staff. A "sale" is an order whose payment is PAID (cancelled and refunded orders have their
 * payment status changed, so they drop out) counted on the day the order was placed, in Cairo time.
 */
@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  private async totals(from: string, to: string): Promise<Totals> {
    const [orders] = await this.prisma.$queryRaw<{ orders: number; revenue: Prisma.Decimal | null }[]>(Prisma.sql`
      SELECT COUNT(*)::int AS orders, COALESCE(SUM("total"), 0) AS revenue
      FROM "Order"
      WHERE "paymentStatus" = 'PAID' AND ${cairoDay('"createdAt"')} BETWEEN ${from}::date AND ${to}::date`);
    const [units] = await this.prisma.$queryRaw<{ units: number }[]>(Prisma.sql`
      SELECT COALESCE(SUM(oi."quantity"), 0)::int AS units
      FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId"
      WHERE o."paymentStatus" = 'PAID' AND ${cairoDay('o."createdAt"')} BETWEEN ${from}::date AND ${to}::date`);
    return { revenue: new Prisma.Decimal(orders.revenue ?? 0), orders: orders.orders, units: units.units };
  }

  private shape(t: Totals) {
    return { revenue: t.revenue.toString(), orders: t.orders, units: t.units, averageOrder: (t.orders ? t.revenue.div(t.orders).toDecimalPlaces(2) : new Prisma.Decimal(0)).toString() };
  }

  async report(fromInput?: string, toInput?: string) {
    const to = toInput ?? todayInCairo();
    const from = fromInput ?? isoDay(new Date(Date.parse(`${to}T00:00:00Z`) - 29 * DAY_MS)); // the last 30 days
    const fromDate = parseDay(from);
    const toDate = parseDay(to);
    if (!fromDate || !toDate) throw new BadRequestException('Dates must be real days in YYYY-MM-DD form');
    if (fromDate > toDate) throw new BadRequestException('The start date must not be after the end date');
    const days = Math.round((toDate.getTime() - fromDate.getTime()) / DAY_MS) + 1;
    if (days > MAX_DAYS) throw new BadRequestException(`A report covers at most ${MAX_DAYS} days`);

    // The period right before, of the same length, to compare with.
    const prevTo = isoDay(new Date(fromDate.getTime() - DAY_MS));
    const prevFrom = isoDay(new Date(fromDate.getTime() - days * DAY_MS));

    const [now, before] = await Promise.all([this.totals(from, to), this.totals(prevFrom, prevTo)]);
    const avg = (t: Totals) => (t.orders ? t.revenue.div(t.orders) : new Prisma.Decimal(0));

    const dailyRows = await this.prisma.$queryRaw<{ day: string; orders: number; revenue: Prisma.Decimal }[]>(Prisma.sql`
      SELECT to_char(${cairoDay('"createdAt"')}, 'YYYY-MM-DD') AS day, COUNT(*)::int AS orders, SUM("total") AS revenue
      FROM "Order"
      WHERE "paymentStatus" = 'PAID' AND ${cairoDay('"createdAt"')} BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1`);
    const byDay = new Map(dailyRows.map((r) => [r.day, r]));
    const daily = Array.from({ length: days }, (_, i) => {
      const date = isoDay(new Date(fromDate.getTime() + i * DAY_MS));
      const row = byDay.get(date);
      return { date, orders: row?.orders ?? 0, revenue: new Prisma.Decimal(row?.revenue ?? 0).toString() };
    });

    const topProducts = await this.prisma.$queryRaw<{ id: string; sku: string; name: string; units: number; revenue: Prisma.Decimal }[]>(Prisma.sql`
      SELECT p."id", p."sku",
             COALESCE(ar."name", (SELECT t."name" FROM "ProductTranslation" t WHERE t."productId" = p."id" LIMIT 1), p."sku") AS name,
             SUM(oi."quantity")::int AS units, SUM(oi."subtotal") AS revenue
      FROM "OrderItem" oi
      JOIN "Order" o ON o."id" = oi."orderId"
      JOIN "Product" p ON p."id" = oi."productId"
      LEFT JOIN "ProductTranslation" ar ON ar."productId" = p."id" AND ar."locale" = 'ar'
      WHERE o."paymentStatus" = 'PAID' AND ${cairoDay('o."createdAt"')} BETWEEN ${from}::date AND ${to}::date
      GROUP BY p."id", p."sku", ar."name"
      ORDER BY units DESC, revenue DESC, p."sku"
      LIMIT 10`);

    // Parts on sale that have stock but sold nothing in the period: money sitting on the shelf.
    const slowMovers = await this.prisma.$queryRaw<{ id: string; sku: string; name: string; stock: number }[]>(Prisma.sql`
      SELECT p."id", p."sku",
             COALESCE(ar."name", (SELECT t."name" FROM "ProductTranslation" t WHERE t."productId" = p."id" LIMIT 1), p."sku") AS name,
             inv."stock" AS stock
      FROM "Product" p
      JOIN "Inventory" inv ON inv."productId" = p."id"
      LEFT JOIN "ProductTranslation" ar ON ar."productId" = p."id" AND ar."locale" = 'ar'
      WHERE p."isActive" AND p."isPublished" AND inv."stock" > 0
        AND NOT EXISTS (
          SELECT 1 FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId"
          WHERE oi."productId" = p."id" AND o."paymentStatus" = 'PAID' AND ${cairoDay('o."createdAt"')} BETWEEN ${from}::date AND ${to}::date)
      ORDER BY inv."stock" DESC, p."sku"
      LIMIT 20`);

    return {
      from,
      to,
      days,
      previous: { from: prevFrom, to: prevTo },
      summary: this.shape(now),
      previousSummary: this.shape(before),
      change: { revenue: percent(now.revenue, before.revenue), orders: percent(new Prisma.Decimal(now.orders), new Prisma.Decimal(before.orders)), units: percent(new Prisma.Decimal(now.units), new Prisma.Decimal(before.units)), averageOrder: percent(avg(now), avg(before)) },
      daily,
      topProducts: topProducts.map((r) => ({ id: r.id, sku: r.sku, name: r.name, units: r.units, revenue: new Prisma.Decimal(r.revenue).toString() })),
      slowMovers,
    };
  }
}
