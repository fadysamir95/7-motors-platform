import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { normalizeText, normalized } from '../catalog/product-search';
import { SALE_STATUSES } from '../orders/order-state';
import { MAINTENANCE_REMINDER_NOTE } from '../bookings/booking-state';

const ORDER_ROLES = ['SUPER_ADMIN', 'ADMIN'];
const SERVICE_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'];
const TIMELINE_CAP = 200;

/** Only digits of a phone column. */
const digitsOf = (col: string) => Prisma.raw(`regexp_replace(COALESCE(${col}, ''), '\\D', '', 'g')`);

/**
 * Staff search over customers and the history of one customer.
 *
 * The data has no single customer table: signed-in customers have a CustomerProfile, guests only leave a name and a
 * phone on an order or a booking. So a "customer" here is a phone number (the last ten digits, so 010..., +2010... and
 * 0020 10... are the same) plus every profile that has it. Records are never merged by name and nothing is written:
 * an order or booking with no account is shown under a number only when its own phone matches, and is flagged
 * "via phone". A record that belongs to an account stays with that account.
 */
@Injectable()
export class CustomersAdminService {
  constructor(private prisma: PrismaService) {}

  /** The SQL conditions for a search text (name words in any order, or 3+ digits of a phone); empty when the text is unusable. */
  private conditionsFor(q: string): Prisma.Sql[] {
    const text = q.trim();
    const terms = [...new Set(normalizeText(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 5);
    const digits = text.replace(/\D/g, '').replace(/^0+/, '');
    const nameNorm = normalized('name');
    const conditions: Prisma.Sql[] = [];
    if (terms.length) conditions.push(Prisma.sql`bool_or(${Prisma.join(terms.map((t) => Prisma.sql`${nameNorm} LIKE ${`%${t.replace(/[\\%_]/g, '\\$&')}%`} ESCAPE '\\'`), ' AND ')})`);
    if (digits.length >= 3) conditions.push(Prisma.sql`bool_or(digits LIKE ${`%${digits}%`})`);
    return conditions;
  }

  /** One row per customer (a phone number, see above), newest activity first. `having` empty = everybody. */
  private async customerRows(having: Prisma.Sql | null, limit: number, offset: number) {
    const rows = await this.prisma.$queryRaw<{ key: string; name: string | null; phone: string | null; lastAt: Date; records: number; hasAccount: boolean; total: number }[]>(Prisma.sql`
      WITH src AS (
        SELECT 'profile' AS kind, c."id" AS rid, c."fullName" AS name, c."phone" AS phone, c."createdAt" AS at FROM "CustomerProfile" c
        UNION ALL SELECT 'order', o."id", COALESCE(o."guestName", ''), o."guestPhone", o."createdAt" FROM "Order" o WHERE o."customerId" IS NULL
        UNION ALL SELECT 'booking', b."id", b."fullName", b."phone", b."createdAt" FROM "ServiceBooking" b WHERE b."customerId" IS NULL
      ), keyed AS (
        SELECT *, ${digitsOf('phone')} AS digits FROM src
      ), k AS (
        SELECT *, CASE WHEN length(digits) >= 7 THEN right(digits, 10) WHEN kind = 'profile' THEN 'p:' || rid ELSE kind || ':' || rid END AS ckey FROM keyed
      )
      SELECT ckey AS key,
             (array_agg(name ORDER BY (kind = 'profile') DESC, at DESC) FILTER (WHERE name <> ''))[1] AS name,
             (array_agg(phone ORDER BY (kind = 'profile') DESC, at DESC) FILTER (WHERE length(digits) >= 7))[1] AS phone,
             MAX(at) AS "lastAt", COUNT(*)::int AS records, bool_or(kind = 'profile') AS "hasAccount",
             COUNT(*) OVER ()::int AS total
      FROM k GROUP BY ckey
      ${having ? Prisma.sql`HAVING ${having}` : Prisma.empty}
      ORDER BY MAX(at) DESC, ckey LIMIT ${limit} OFFSET ${offset}`);
    return rows;
  }

  async search(q: string) {
    const conditions = this.conditionsFor(q);
    if (!conditions.length) return [];
    const rows = await this.customerRows(Prisma.join(conditions, ' OR '), 20, 0);
    return rows.map((r) => ({ key: r.key, name: r.name ?? '', phone: r.phone ?? '', lastAt: r.lastAt, hasAccount: r.hasAccount }));
  }

  /** Every customer, newest activity first, optionally narrowed by a search text; paged (the total counts all matches). */
  async list(q: string | undefined, page: number, pageSize: number) {
    const text = (q ?? '').trim();
    let having: Prisma.Sql | null = null;
    if (text) {
      // Same floor as the search box: 2+ characters, or 3+ digits of a phone. Anything shorter matches nobody.
      if (text.length < 2 && text.replace(/\D/g, '').length < 3) return { items: [], total: 0, page, pageSize };
      const conditions = this.conditionsFor(text);
      if (!conditions.length) return { items: [], total: 0, page, pageSize };
      having = Prisma.join(conditions, ' OR ');
    }
    const rows = await this.customerRows(having, pageSize, (page - 1) * pageSize);
    return {
      items: rows.map((r) => ({ key: r.key, name: r.name ?? '', phone: r.phone ?? '', lastAt: r.lastAt, hasAccount: r.hasAccount, records: r.records })),
      total: rows[0]?.total ?? 0,
      page,
      pageSize,
    };
  }

  /** Ids of the profiles, and of the account-less orders and bookings, whose phone is this key. */
  private async idsForPhone(key: string) {
    const match = (table: string, col: string, extra = Prisma.empty) =>
      this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT "id" FROM ${Prisma.raw(`"${table}"`)}
        WHERE length(${digitsOf(`"${col}"`)}) >= 7 AND right(${digitsOf(`"${col}"`)}, 10) = ${key} ${extra}`);
    const [profiles, orders, bookings] = await Promise.all([
      match('CustomerProfile', 'phone'),
      match('Order', 'guestPhone', Prisma.sql`AND "customerId" IS NULL`),
      match('ServiceBooking', 'phone', Prisma.sql`AND "customerId" IS NULL`),
    ]);
    return { profiles: profiles.map((r) => r.id), orders: orders.map((r) => r.id), bookings: bookings.map((r) => r.id) };
  }

  async history(key: string, roles: string[]) {
    const canOrders = roles.some((r) => ORDER_ROLES.includes(r));
    const canBookings = roles.some((r) => SERVICE_ROLES.includes(r));
    let profileIds: string[] = [];
    let phoneOrderIds: string[] = [];
    let phoneBookingIds: string[] = [];
    if (/^\d+$/.test(key)) ({ profiles: profileIds, orders: phoneOrderIds, bookings: phoneBookingIds } = await this.idsForPhone(key));
    else if (key.startsWith('p:')) profileIds = [key.slice(2)];
    else if (key.startsWith('order:')) phoneOrderIds = [key.slice(6)];
    else phoneBookingIds = [key.slice(8)];

    const profiles = profileIds.length ? await this.prisma.customerProfile.findMany({ where: { id: { in: profileIds } }, orderBy: { createdAt: 'desc' } }) : [];
    const [orders, bookings] = await Promise.all([
      this.prisma.order.findMany({
            where: { OR: [{ id: { in: phoneOrderIds } }, { customerId: { in: profileIds } }] },
            select: { id: true, orderNumber: true, status: true, paymentStatus: true, total: true, createdAt: true, customerId: true, guestName: true, guestPhone: true, deliveryAddress: true, _count: { select: { items: true } } },
            orderBy: { createdAt: 'desc' },
            take: canOrders ? TIMELINE_CAP : 0, // a role that may not see orders gets none
          }),
      this.prisma.serviceBooking.findMany({
            where: { OR: [{ id: { in: phoneBookingIds } }, { customerId: { in: profileIds } }] },
            select: {
              id: true, bookingRef: true, status: true, date: true, startTime: true, createdAt: true, customerId: true, fullName: true, phone: true, licenseNumber: true, vehicleYear: true,
              model: { select: { name: true } },
              statusHistory: { where: { status: 'COMPLETED', OR: [{ note: null }, { note: { not: MAINTENANCE_REMINDER_NOTE } }] }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
              services: { select: { serviceType: { select: { slug: true, translations: { select: { locale: true, name: true } } } } } },
            },
            orderBy: [{ date: 'desc' }, { startTime: 'desc' }],
            take: canBookings ? TIMELINE_CAP : 0,
          }),
    ]);
    if (!profiles.length && !orders.length && !bookings.length) throw new NotFoundException('Customer not found');

    const timeline = [
      ...orders.map((o) => ({
        type: 'order' as const, id: o.id, at: o.createdAt, via: o.customerId ? ('account' as const) : ('phone' as const),
        orderNumber: o.orderNumber, status: o.status, paymentStatus: o.paymentStatus, total: o.total.toString(), itemCount: o._count.items,
      })),
      ...bookings.map((b) => ({
        type: 'booking' as const, id: b.id, at: new Date(`${b.date.toISOString().slice(0, 10)}T${b.startTime}:00Z`), via: b.customerId ? ('account' as const) : ('phone' as const),
        bookingRef: b.bookingRef, status: b.status, date: b.date.toISOString().slice(0, 10), startTime: b.startTime,
        // When the service was marked done (from the status history); null for any other status.
        completedAt: b.status === 'COMPLETED' ? b.statusHistory[0]?.createdAt.toISOString() ?? null : null,
        licenseNumber: b.licenseNumber, vehicle: [b.model?.name, b.vehicleYear].filter(Boolean).join(' · '), services: b.services.map((s) => s.serviceType),
      })),
    ].sort((a, b) => b.at.getTime() - a.at.getTime());

    const profile = profiles[0];
    const latestOrder = orders[0];
    const latestBooking = bookings[0];
    const paid = orders.filter((o) => (SALE_STATUSES as readonly string[]).includes(o.status));
    const totalSpent = paid.reduce((sum, o) => sum.plus(o.total), new Prisma.Decimal(0));
    const lastInteraction = [...orders.map((o) => o.createdAt), ...bookings.map((b) => b.createdAt), ...profiles.map((p) => p.createdAt)].sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

    return {
      key,
      name: profile?.fullName || latestOrder?.guestName || latestBooking?.fullName || '',
      phone: profile?.phone || latestOrder?.guestPhone || latestBooking?.phone || '',
      address: profile?.address || latestOrder?.deliveryAddress || null,
      hasAccount: profiles.length > 0,
      stats: {
        orders: canOrders ? orders.length : null,
        paidOrders: canOrders ? paid.length : null,
        totalSpent: canOrders ? totalSpent.toString() : null,
        completedBookings: canBookings ? bookings.filter((b) => b.status === 'COMPLETED').length : null,
        bookings: canBookings ? bookings.length : null,
        lastInteraction,
      },
      viaPhone: timeline.filter((e) => e.via === 'phone').length,
      timeline: timeline.map((e) => ({ ...e, at: e.at.toISOString() })),
    };
  }
}
