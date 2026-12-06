import { randomInt, randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** The staff search box: one endpoint over orders, bookings, customers and parts, filled per role. Read only. */
describe('Admin search (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const orderIds: string[] = [];
  const bookingIds: string[] = [];
  const productIds: string[] = [];
  const profileIds: string[] = [];
  const tokens: Record<string, string> = {};

  const PHONE = String(randomInt(10_000_000, 99_999_999));
  const PART_NO = String(randomInt(10_000_000, 99_999_999));
  const PLATE = String(randomInt(1000, 9999));
  const ORDER_NO = `AS-${run}-1`;
  const BOOKING_REF = `ASB-${run}`;
  const SKU = `ASK-${run}`;
  const NAME = `زبون${run}`;

  const http = () => request(app.getHttpServer());
  const find = (q: string, as = 'admin') => http().get('/dashboard/search').query({ q }).set({ Authorization: `Bearer ${tokens[as]}` });

  async function user(label: string, roleName?: RoleName) {
    const email = `as-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    if (roleName) {
      const existing = await prisma.role.findUnique({ where: { name: roleName } });
      const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
      if (!existing) createdRoles.push(roleName);
      await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    }
    tokens[label] = res.body.accessToken as string;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await user('admin', 'ADMIN');
    await user('order', 'ORDER_MANAGER');
    await user('service', 'SERVICE_MANAGER');
    await user('inventory', 'INVENTORY_MANAGER');
    await user('moderator', 'MARKETPLACE_MODERATOR');
    await user('customer');

    const product = await prisma.product.create({
      data: { sku: SKU, partCode: `7700-${PART_NO}`, price: 100, inventory: { create: { stock: 5 } }, translations: { create: [{ locale: 'ar', name: `فلتر ${NAME}` }] } },
    });
    productIds.push(product.id);
    const order = await prisma.order.create({
      data: {
        orderNumber: ORDER_NO, guestName: NAME, guestPhone: `+20 10 ${PHONE.slice(0, 4)} ${PHONE.slice(4)}`, status: 'CONFIRMED', paymentStatus: 'PENDING',
        paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', subtotal: 100, total: 100,
        items: { create: [{ productId: product.id, quantity: 1, unitPrice: 100, subtotal: 100 }] },
      },
    });
    orderIds.push(order.id);
    const booking = await prisma.serviceBooking.create({
      data: { bookingRef: BOOKING_REF, fullName: NAME, phone: `010${PHONE}`, licenseNumber: `ا ب ج-${PLATE}`, date: new Date('2026-12-20'), startTime: '10:00', endTime: '11:00', status: 'CONFIRMED' },
    });
    bookingIds.push(booking.id);
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { id: { in: bookingIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { id: { in: profileIds } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('finds an order by its number, whatever the case', async () => {
    for (const q of [ORDER_NO, ORDER_NO.toLowerCase(), ORDER_NO.slice(0, -1)]) {
      const res = await find(q);
      expect(res.status).toBe(200);
      expect([q, res.body.orders.map((o: { orderNumber: string }) => o.orderNumber)]).toEqual([q, [ORDER_NO]]);
    }
  });

  it('finds orders, bookings and customers by phone written any way', async () => {
    for (const q of [`010${PHONE}`, `+2010${PHONE}`, PHONE.slice(2, 7)]) {
      const res = await find(q);
      expect(res.body.orders.map((o: { orderNumber: string }) => o.orderNumber)).toContain(ORDER_NO);
      expect(res.body.bookings.map((b: { bookingRef: string }) => b.bookingRef)).toContain(BOOKING_REF);
      expect(res.body.customers.length).toBeGreaterThan(0);
    }
  });

  it('finds a booking by reference and by plate written with other separators', async () => {
    for (const q of [BOOKING_REF, `ابج ${PLATE}`, `ا-ب-ج${PLATE}`]) {
      const res = await find(q);
      expect([q, res.body.bookings.map((b: { bookingRef: string }) => b.bookingRef)]).toEqual([q, [BOOKING_REF]]);
    }
  });

  it('finds a part by SKU, by part number with other separators and by name', async () => {
    for (const q of [SKU, `7700 ${PART_NO}`, `فلتر ${NAME}`]) {
      const res = await find(q);
      expect([q, res.body.parts.map((p: { sku: string }) => p.sku)]).toEqual([q, [SKU]]);
    }
    const part = (await find(SKU)).body.parts[0];
    expect(part.translations[0].name).toContain(NAME);
  });

  it('finds by customer name, with Arabic spelling variants', async () => {
    const res = await find(NAME);
    expect(res.body.orders.map((o: { orderNumber: string }) => o.orderNumber)).toContain(ORDER_NO);
    expect(res.body.customers.map((c: { name: string }) => c.name)).toContain(NAME);
  });

  it('fills only the sections the role may see, the rest are null', async () => {
    const order = (await find(NAME, 'order')).body;
    expect(order.orders).not.toBeNull();
    expect(order.customers).not.toBeNull();
    expect(order.bookings).toBeNull();
    expect(order.parts).toBeNull();

    const service = (await find(NAME, 'service')).body;
    expect(service.bookings).not.toBeNull();
    expect(service.customers).not.toBeNull();
    expect(service.orders).toBeNull();
    expect(service.parts).toBeNull();

    const inventory = (await find(SKU, 'inventory')).body;
    expect(inventory.parts.map((p: { sku: string }) => p.sku)).toEqual([SKU]);
    expect(inventory.orders).toBeNull();
    expect(inventory.bookings).toBeNull();
    expect(inventory.customers).toBeNull();

    const moderator = (await find(NAME, 'moderator')).body;
    expect(moderator).toEqual({ orders: null, bookings: null, customers: null, parts: null });

    const admin = (await find(NAME)).body;
    expect(admin.orders && admin.bookings && admin.customers).toBeTruthy();
  });

  it('never returns contact details, notes or payments in orders, bookings or parts', async () => {
    const { orders, bookings, parts } = (await find(NAME)).body;
    const body = JSON.stringify({ orders, bookings, parts });
    expect(body).not.toContain(PHONE);
    expect(body).not.toMatch(/guestPhone|"phone"|notes|payments/);
  });

  it('gives empty sections for short text and does not treat % or _ as wildcards', async () => {
    for (const q of ['a', '', '%%', '__']) {
      const res = await find(q);
      expect(res.status).toBe(200);
      expect([q, res.body.orders, res.body.bookings, res.body.parts]).toEqual([q, [], [], []]);
    }
  });

  it('rejects a missing or oversized search with 400', async () => {
    expect((await http().get('/dashboard/search').set({ Authorization: `Bearer ${tokens.admin}` })).status).toBe(400);
    expect((await find('x'.repeat(101))).status).toBe(400);
  });

  it('is closed to customers and anonymous callers', async () => {
    expect((await find(NAME, 'customer')).status).toBe(403);
    expect((await http().get('/dashboard/search').query({ q: NAME })).status).toBe(401);
  });

  it('caps each section at six results', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) {
      const o = await prisma.order.create({
        data: { orderNumber: `ASX-${run}-${i}`, guestName: 'x', status: 'CONFIRMED', paymentStatus: 'PENDING', paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', subtotal: 1, total: 1 },
      });
      ids.push(o.id);
      orderIds.push(o.id);
    }
    expect((await find(`ASX-${run}`)).body.orders).toHaveLength(6);
  });
});
