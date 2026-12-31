import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersAdminService } from '../customers/customers-admin.service';
import { normalizeText, normalized, rankedProductIds, searchTerms } from '../catalog/product-search';

const ORDER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'];
const SERVICE_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'];
const PART_ROLES = ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER'];
const PER_SECTION = 6;

const likeEscape = (s: string) => s.replace(/[\\%_]/g, '\\$&');
/** The digits of a typed phone without the country prefix or leading zeros, so 010..., +2010... and 0020 10... look the same. */
const phoneDigits = (text: string) => {
  let d = text.replace(/\D/g, '');
  if (d.startsWith('0020')) d = d.slice(4);
  else if (d.startsWith('20') && d.length > 10) d = d.slice(2);
  return d.replace(/^0+/, '');
};
const digitsOf = (expr: string) => Prisma.raw(`regexp_replace(COALESCE(${expr}, ''), '\\D', '', 'g')`);

/**
 * One search box for the staff area. Each section is looked up only when the caller's role may see it (the others are
 * `null`), reusing the rules the individual pages already have: customers by name or phone (`CustomersAdminService`),
 * parts by name, SKU or part number (`rankedProductIds`). Orders are found by order number, customer name or phone;
 * bookings by reference, plate, name or phone. Phones match on digits in any written form. Read only, capped per section.
 */
@Injectable()
export class AdminSearchService {
  constructor(private prisma: PrismaService, private customers: CustomersAdminService) {}

  async search(roles: string[], raw: string) {
    const q = raw.trim();
    const digits = phoneDigits(q);
    const usable = q.length >= 2 || digits.length >= 3;
    const canOrders = roles.some((r) => ORDER_ROLES.includes(r));
    const canBookings = roles.some((r) => SERVICE_ROLES.includes(r));
    const canParts = roles.some((r) => PART_ROLES.includes(r));
    const canCustomers = canBookings || roles.some((r) => r === 'SUPER_ADMIN' || r === 'ADMIN');
    if (!usable) {
      return { orders: canOrders ? [] : null, bookings: canBookings ? [] : null, customers: canCustomers ? [] : null, parts: canParts ? [] : null };
    }
    const [orders, bookings, customers, parts] = await Promise.all([
      canOrders ? this.orders(q, digits) : null,
      canBookings ? this.bookings(q, digits) : null,
      canCustomers ? this.customers.search(q).then((r) => r.slice(0, PER_SECTION)) : null,
      canParts ? this.parts(q) : null,
    ]);
    return { orders, bookings, customers, parts };
  }

  /** SQL for "every word is in this name" and "these digits are in this phone", joined by OR. */
  private personMatch(nameExpr: string, phoneExprs: string[], q: string, digits: string): Prisma.Sql[] {
    const terms = [...new Set(normalizeText(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 5);
    const out: Prisma.Sql[] = [];
    const name = normalized(nameExpr);
    if (terms.length) out.push(Prisma.sql`(${Prisma.join(terms.map((t) => Prisma.sql`${name} LIKE ${`%${likeEscape(t)}%`} ESCAPE '\\'`), ' AND ')})`);
    if (digits.length >= 3) for (const p of phoneExprs) out.push(Prisma.sql`${digitsOf(p)} LIKE ${`%${digits}%`}`);
    return out;
  }

  private async orders(q: string, digits: string) {
    const conditions = [
      Prisma.sql`upper(o."orderNumber") LIKE ${`%${likeEscape(q.toUpperCase())}%`} ESCAPE '\\'`,
      ...this.personMatch(`COALESCE(o."guestName", c."fullName")`, ['o."guestPhone"', 'c."phone"'], q, digits),
    ];
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT o."id" FROM "Order" o LEFT JOIN "CustomerProfile" c ON c."id" = o."customerId"
      WHERE ${Prisma.join(conditions, ' OR ')}
      ORDER BY o."createdAt" DESC LIMIT ${PER_SECTION}`);
    if (!rows.length) return [];
    const found = await this.prisma.order.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      select: { id: true, orderNumber: true, status: true, total: true, createdAt: true, guestName: true, customer: { select: { fullName: true } } },
    });
    const byId = new Map(found.map((o) => [o.id, o]));
    return rows.map((r) => byId.get(r.id)).filter((o): o is NonNullable<typeof o> => !!o).map((o) => ({
      id: o.id, orderNumber: o.orderNumber, status: o.status, total: o.total.toString(), createdAt: o.createdAt, name: o.guestName ?? o.customer?.fullName ?? '',
    }));
  }

  private async bookings(q: string, digits: string) {
    // A plate is compared without spaces or dashes ("أ ب ج 123" = "أبج-123").
    const plate = normalizeText(q).replace(/[\s_./-]/g, '');
    const conditions = [
      Prisma.sql`upper(b."bookingRef") LIKE ${`%${likeEscape(q.toUpperCase())}%`} ESCAPE '\\'`,
      ...this.personMatch(`COALESCE(b."fullName", c."fullName")`, ['b."phone"', 'c."phone"'], q, digits),
    ];
    if (plate.length >= 2) conditions.push(Prisma.sql`regexp_replace(${normalized('b."licenseNumber"')}, '[[:space:]_./-]', '', 'g') LIKE ${`%${likeEscape(plate)}%`} ESCAPE '\\'`);
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT b."id" FROM "ServiceBooking" b LEFT JOIN "CustomerProfile" c ON c."id" = b."customerId"
      WHERE ${Prisma.join(conditions, ' OR ')}
      ORDER BY b."date" DESC, b."startTime" DESC LIMIT ${PER_SECTION}`);
    if (!rows.length) return [];
    const found = await this.prisma.serviceBooking.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      select: { id: true, bookingRef: true, status: true, date: true, startTime: true, fullName: true, licenseNumber: true },
    });
    const byId = new Map(found.map((b) => [b.id, b]));
    return rows.map((r) => byId.get(r.id)).filter((b): b is NonNullable<typeof b> => !!b);
  }

  private async parts(q: string) {
    if (!searchTerms(q).length) return [];
    const ids = ((await rankedProductIds(this.prisma, q)) ?? []).slice(0, PER_SECTION);
    if (!ids.length) return [];
    const found = await this.prisma.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, sku: true, partCode: true, brand: true, isActive: true, translations: { select: { locale: true, name: true } } },
    });
    const byId = new Map(found.map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
  }
}
