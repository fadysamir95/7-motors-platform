import { BadRequestException, Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_BOOKING_STATUSES } from '../bookings/booking-state';
import { StatsBucket, StatsPreset } from './dto/stats-query.dto';
import { returnedStatus, saleDay, saleStatus } from '../orders/revenue';
import { ACTIVE_STATUSES } from '../orders/order-state';

const TZ = 'Africa/Cairo';
const DAY_MS = 86_400_000;
const MAX_DAYS = 366;
/** Same meaning as the "low stock" filter of the parts list. */

export const ORDER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'];
export const SERVICE_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'];
export const STOCK_ROLES = ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER'];

const cairoDay = (column: string) => Prisma.raw(`((${column} AT TIME ZONE 'UTC') AT TIME ZONE '${TZ}')::date`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const todayInCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const validDay = (s: string) => {
  const d = day(s);
  return !Number.isNaN(d.getTime()) && iso(d) === s ? d : null;
};
const percent = (now: Prisma.Decimal, before: Prisma.Decimal): number | null =>
  before.isZero() ? null : Math.round(now.minus(before).div(before).times(1000).toNumber()) / 10;

/** First day of the bucket (Monday for a week, the 1st for a month) that a Cairo day belongs to. */
function bucketStart(d: Date, bucket: StatsBucket): string {
  if (bucket === 'day') return iso(d);
  if (bucket === 'month') return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return iso(new Date(d.getTime() - dow * DAY_MS));
}

/** Resolves a preset to Cairo days. "This month" and "this year" run up to today. */
export function resolvePeriod(preset: StatsPreset = '30d', fromIn?: string, toIn?: string) {
  const today = todayInCairo();
  const t = day(today);
  let from = today;
  let to = today;
  switch (preset) {
    case 'today': break;
    case 'yesterday': from = to = iso(new Date(t.getTime() - DAY_MS)); break;
    case '7d': from = iso(new Date(t.getTime() - 6 * DAY_MS)); break;
    case '30d': from = iso(new Date(t.getTime() - 29 * DAY_MS)); break;
    case 'month': from = iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1))); break;
    case 'lastMonth':
      from = iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1)));
      to = iso(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0)));
      break;
    case 'year': from = iso(new Date(Date.UTC(t.getUTCFullYear(), 0, 1))); break;
    case 'custom':
      if (!fromIn || !toIn) throw new BadRequestException('A custom period needs both from and to');
      from = fromIn;
      to = toIn;
      break;
  }
  const f = validDay(from);
  const e = validDay(to);
  if (!f || !e) throw new BadRequestException('Dates must be real days in YYYY-MM-DD form');
  if (f > e) throw new BadRequestException('The start date must not be after the end date');
  const days = Math.round((e.getTime() - f.getTime()) / DAY_MS) + 1;
  if (days > MAX_DAYS) throw new BadRequestException(`A period covers at most ${MAX_DAYS} days`);
  return { from, to, days, fromDate: f, toDate: e, today };
}

/**
 * The numbers behind the staff dashboard. A sale is a shipped order (see orders/revenue.ts), counted on the Cairo day it
 * shipped; cancelled and returned orders are not sales and payment status plays no part. Each section is returned only
 * to the roles that may see it.
 */
@Injectable()
export class StatsService {
  constructor(private prisma: PrismaService) {}

  private async salesTotals(from: string, to: string) {
    const [o] = await this.prisma.$queryRaw<{ orders: number; revenue: Prisma.Decimal | null; shipping: Prisma.Decimal | null }[]>(Prisma.sql`
      SELECT COUNT(*)::int AS orders, COALESCE(SUM("total"), 0) AS revenue, COALESCE(SUM("shippingFee"), 0) AS shipping
      FROM "Order" WHERE ${saleStatus()} AND ${saleDay()} BETWEEN ${from}::date AND ${to}::date`);
    const [u] = await this.prisma.$queryRaw<{ units: number }[]>(Prisma.sql`
      SELECT COALESCE(SUM(oi."quantity"), 0)::int AS units FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId"
      WHERE ${saleStatus('o')} AND ${saleDay('o')} BETWEEN ${from}::date AND ${to}::date`);
    const revenue = new Prisma.Decimal(o.revenue ?? 0);
    return { orders: o.orders, revenue, shipping: new Prisma.Decimal(o.shipping ?? 0), units: u.units, average: o.orders ? revenue.div(o.orders).toDecimalPlaces(2) : new Prisma.Decimal(0) };
  }

  private async sales(p: ReturnType<typeof resolvePeriod>, bucket: StatsBucket, prevFrom: string, prevTo: string) {
    const [now, before] = await Promise.all([this.salesTotals(p.from, p.to), this.salesTotals(prevFrom, prevTo)]);
    const D = (n: number) => new Prisma.Decimal(n);
    // Orders that shipped in the period and were returned afterwards: they are out of the net figures above and are
    // added back only for "sales before returns".
    const [ret] = await this.prisma.$queryRaw<{ orders: number; amount: Prisma.Decimal | null }[]>(Prisma.sql`
      SELECT COUNT(*)::int AS orders, COALESCE(SUM("total"), 0) AS amount FROM "Order"
      WHERE ${returnedStatus()} AND ${saleDay()} BETWEEN ${p.from}::date AND ${p.to}::date`);
    const returned = new Prisma.Decimal(ret.amount ?? 0);
    const activeOrders = await this.prisma.order.count({ where: { status: { in: [...ACTIVE_STATUSES] } } });

    const trunc = bucket === 'day' ? Prisma.raw(`${'d'}`) : Prisma.raw(`date_trunc('${bucket}', d)::date`);
    const rows = await this.prisma.$queryRaw<{ start: string; orders: number; revenue: Prisma.Decimal }[]>(Prisma.sql`
      SELECT to_char(${trunc}, 'YYYY-MM-DD') AS start, COUNT(*)::int AS orders, SUM(t) AS revenue
      FROM (SELECT ${saleDay()} AS d, "total" AS t FROM "Order"
            WHERE ${saleStatus()} AND ${saleDay()} BETWEEN ${p.from}::date AND ${p.to}::date) x
      GROUP BY 1`);
    const byStart = new Map(rows.map((r) => [r.start, r]));
    const starts: string[] = [];
    for (let i = 0; i < p.days; i++) {
      const s = bucketStart(new Date(p.fromDate.getTime() + i * DAY_MS), bucket);
      if (starts[starts.length - 1] !== s) starts.push(s);
    }
    const series = starts.map((start) => ({ start, orders: byStart.get(start)?.orders ?? 0, revenue: new Prisma.Decimal(byStart.get(start)?.revenue ?? 0).toString() }));

    // Every order placed in the period, whatever its payment state, grouped by order status.
    const statusRows = await this.prisma.$queryRaw<{ status: string; n: number }[]>(Prisma.sql`
      SELECT "status"::text AS status, COUNT(*)::int AS n FROM "Order"
      WHERE ${cairoDay('"createdAt"')} BETWEEN ${p.from}::date AND ${p.to}::date GROUP BY 1`);
    const ordersByStatus = Object.fromEntries(statusRows.map((r) => [r.status, r.n]));

    const top = (orderBy: 'units' | 'revenue') =>
      this.prisma.$queryRaw<{ id: string; sku: string; name: string; image: string | null; units: number; revenue: Prisma.Decimal }[]>(Prisma.sql`
        SELECT p."id", p."sku",
               COALESCE(ar."name", (SELECT t."name" FROM "ProductTranslation" t WHERE t."productId" = p."id" LIMIT 1), p."sku") AS name,
               (SELECT i."url" FROM "ProductImage" i WHERE i."productId" = p."id" ORDER BY i."sortOrder", i."createdAt" LIMIT 1) AS image,
               SUM(oi."quantity")::int AS units, SUM(oi."subtotal") AS revenue
        FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId" JOIN "Product" p ON p."id" = oi."productId"
        LEFT JOIN "ProductTranslation" ar ON ar."productId" = p."id" AND ar."locale" = 'ar'
        WHERE ${saleStatus('o')} AND ${saleDay('o')} BETWEEN ${p.from}::date AND ${p.to}::date
        GROUP BY p."id", p."sku", ar."name"
        ORDER BY ${Prisma.raw(orderBy)} DESC, ${Prisma.raw(orderBy === 'units' ? 'revenue' : 'units')} DESC, p."sku"
        LIMIT 10`);
    const [byUnits, byRevenue] = await Promise.all([top('units'), top('revenue')]);

    // Sales by the part's category (item totals of sale orders; shipping is not part of it). A part with no category is one row with a null id.
    const categoryRows = await this.prisma.$queryRaw<{ id: string | null; slug: string | null; nameAr: string | null; nameEn: string | null; units: number; revenue: Prisma.Decimal }[]>(Prisma.sql`
      SELECT c."id", c."slug", ar."name" AS "nameAr", en."name" AS "nameEn", SUM(oi."quantity")::int AS units, SUM(oi."subtotal") AS revenue
      FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId" JOIN "Product" p ON p."id" = oi."productId"
      LEFT JOIN "ProductCategory" c ON c."id" = p."categoryId"
      LEFT JOIN "ProductCategoryTranslation" ar ON ar."categoryId" = c."id" AND ar."locale" = 'ar'
      LEFT JOIN "ProductCategoryTranslation" en ON en."categoryId" = c."id" AND en."locale" = 'en'
      WHERE ${saleStatus('o')} AND ${saleDay('o')} BETWEEN ${p.from}::date AND ${p.to}::date
      GROUP BY c."id", c."slug", ar."name", en."name"
      ORDER BY revenue DESC, units DESC, c."slug" NULLS LAST
      LIMIT 12`);
    const salesByCategory = categoryRows.map((r) => ({ id: r.id, slug: r.slug, nameAr: r.nameAr, nameEn: r.nameEn, units: r.units, revenue: new Prisma.Decimal(r.revenue).toString() }));
    const shape = (r: (typeof byUnits)[number]) => ({ id: r.id, sku: r.sku, name: r.name, image: r.image, units: r.units, revenue: new Prisma.Decimal(r.revenue).toString() });

    return {
      revenue: now.revenue.toString(),
      netRevenue: now.revenue.toString(),
      grossRevenue: now.revenue.plus(returned).toString(),
      returns: { orders: ret.orders, amount: returned.toString() },
      activeOrders,
      shippedOrders: now.orders,
      orders: now.orders,
      averageOrder: now.average.toString(),
      units: now.units,
      shippingFees: now.shipping.toString(),
      previous: { revenue: before.revenue.toString(), orders: before.orders, averageOrder: before.average.toString(), units: before.units },
      change: { revenue: percent(now.revenue, before.revenue), orders: percent(D(now.orders), D(before.orders)), averageOrder: percent(now.average, before.average), units: percent(D(now.units), D(before.units)) },
      series,
      ordersByStatus,
      pendingOrders: (ordersByStatus['CONFIRMED'] ?? 0) + (ordersByStatus['PENDING_PAYMENT'] ?? 0),
      cancelledOrders: ordersByStatus['CANCELLED'] ?? 0,
      salesByCategory,
      topByUnits: byUnits.map(shape),
      topByRevenue: byRevenue.map(shape),
    };
  }

  private async bookingCounts(where: Prisma.ServiceBookingWhereInput) {
    const rows = await this.prisma.serviceBooking.groupBy({ by: ['status'], where, _count: { _all: true } });
    const n = (s: BookingStatus) => rows.find((r) => r.status === s)?._count._all ?? 0;
    return {
      total: rows.reduce((sum, r) => sum + r._count._all, 0),
      awaiting: n('PENDING_CONFIRMATION'),
      confirmed: n('CONFIRMED') + n('RESCHEDULED'),
      completed: n('COMPLETED'),
      cancelled: n('CANCELLED') + n('REJECTED'),
    };
  }

  private async bookings(p: ReturnType<typeof resolvePeriod>) {
    const today = day(p.today);
    const [todayCounts, periodCounts, upcoming] = await Promise.all([
      this.bookingCounts({ date: today }),
      this.bookingCounts({ date: { gte: p.fromDate, lte: p.toDate } }),
      this.prisma.serviceBooking.count({ where: { date: { gt: today }, status: { in: [...ACTIVE_BOOKING_STATUSES] } } }),
    ]);
    return { today: todayCounts, period: periodCounts, upcoming };
  }

  private async stock() {
    const [row] = await this.prisma.$queryRaw<{ low: number; out: number }[]>(Prisma.sql`
      SELECT COUNT(*) FILTER (WHERE inv."stock" > 0 AND NOT inv."lowStockIgnored" AND inv."stock" <= inv."lowStockThreshold")::int AS low,
             COUNT(*) FILTER (WHERE inv."stock" <= 0)::int AS out
      FROM "Inventory" inv JOIN "Product" p ON p."id" = inv."productId" WHERE p."isActive"`);
    return { lowStock: row.low, outOfStock: row.out };
  }

  async stats(roles: string[], preset: StatsPreset | undefined, fromIn: string | undefined, toIn: string | undefined, bucketIn: StatsBucket | undefined) {
    const p = resolvePeriod(preset, fromIn, toIn);
    const bucket: StatsBucket = bucketIn ?? (p.days <= 31 ? 'day' : p.days <= 120 ? 'week' : 'month');
    const prevTo = iso(new Date(p.fromDate.getTime() - DAY_MS));
    const prevFrom = iso(new Date(p.fromDate.getTime() - p.days * DAY_MS));
    const has = (allowed: string[]) => roles.some((r) => allowed.includes(r));

    const [sales, bookings, stock, pendingPayment, pendingBookings] = await Promise.all([
      has(ORDER_ROLES) ? this.sales(p, bucket, prevFrom, prevTo) : null,
      has(SERVICE_ROLES) ? this.bookings(p) : null,
      has(STOCK_ROLES) ? this.stock() : null,
      has(ORDER_ROLES) ? this.prisma.order.count({ where: { status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] } } }) : null,
      has(SERVICE_ROLES) ? this.prisma.serviceBooking.count({ where: { status: 'PENDING_CONFIRMATION' } }) : null,
    ]);

    return {
      period: { preset: preset ?? '30d', from: p.from, to: p.to, days: p.days, bucket, previous: { from: prevFrom, to: prevTo } },
      sales,
      bookings,
      alerts: {
        lowStock: stock?.lowStock ?? null,
        outOfStock: stock?.outOfStock ?? null,
        ordersAwaitingPayment: pendingPayment,
        bookingsAwaitingConfirmation: pendingBookings,
      },
    };
  }
}
