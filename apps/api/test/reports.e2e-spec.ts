import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { OrderStatus, PaymentStatus, RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/**
 * Sales report. Orders are created directly with chosen dates, in January 2001 and December 2000 (winter, Cairo is
 * UTC+2), so nothing else in the database can fall in the periods under test.
 */
describe('Sales report (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const orderIds: string[] = [];
  const productIds: string[] = [];
  let managerToken: string;
  let followToken: string;
  let inventoryToken: string;
  let customerToken: string;
  let seq = 0;
  let pA: string; // sells most
  let pB: string;
  let pSlow: string; // in stock, sells nothing
  let pEmpty: string; // no stock
  let pHidden: string; // not published

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const report = (qs: string, token = managerToken) => http().get(`/dashboard/reports${qs}`).set(authed(token));
  const JAN = '?from=2001-01-01&to=2001-01-31';

  async function user(label: string, roleName?: RoleName) {
    const email = `rep-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    if (roleName) {
      const existing = await prisma.role.findUnique({ where: { name: roleName } });
      const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
      if (!existing) createdRoles.push(roleName);
      await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    }
    return res.body.accessToken as string;
  }

  async function product(label: string, opts: { stock?: number; published?: boolean; ar?: string } = {}) {
    const p = await prisma.product.create({
      data: {
        sku: `RP-${run}-${label}`,
        price: 100,
        isPublished: opts.published ?? true,
        inventory: { create: { stock: opts.stock ?? 5 } },
        translations: { create: [{ locale: 'ar', name: opts.ar ?? `قطعة ${label}` }, { locale: 'en', name: `Part ${label}` }] },
      },
    });
    productIds.push(p.id);
    return p.id;
  }

  /** An order placed at `at` (UTC) with the given lines; the total is the sum of the lines. */
  async function order(at: string, lines: [string, number, number][], opts: { status?: OrderStatus; payment?: PaymentStatus } = {}) {
    const total = lines.reduce((s, [, q, u]) => s + q * u, 0);
    const o = await prisma.order.create({
      data: {
        orderNumber: `RPT-${run}-${seq++}`,
        status: opts.status ?? 'SHIPPED',
        paymentStatus: opts.payment ?? 'PAID',
        paymentMethod: 'CASH',
        fulfillmentMethod: 'PICKUP',
        subtotal: total,
        tax: 0,
        shippingFee: 0,
        total,
        createdAt: new Date(at),
        items: { create: lines.map(([productId, quantity, unitPrice]) => ({ productId, quantity, unitPrice, subtotal: quantity * unitPrice })) },
      },
    });
    orderIds.push(o.id);
    return o.id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    managerToken = await user('manager', 'ADMIN');
    followToken = await user('follow', 'ORDER_MANAGER');
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
    customerToken = await user('customer');
    pA = await product('A', { ar: 'فلتر زيت' });
    pB = await product('B');
    pSlow = await product('slow', { stock: 999_999 });
    pEmpty = await product('empty', { stock: 0 });
    pHidden = await product('hidden', { stock: 999_998, published: false });

    // --- January 2001 (the period under test)
    await order('2001-01-05T10:00:00Z', [[pA, 3, 100], [pB, 1, 50]]); // 350, 4 units
    await order('2001-01-05T12:00:00Z', [[pA, 2, 100]]); // 200, 2 units (same day)
    await order('2001-01-20T09:00:00Z', [[pB, 4, 25]]); // 100, 4 units
    await order('2001-01-31T22:30:00Z', [[pA, 1, 100]]); // 00:30 on 1 Feb in Cairo: NOT January
    await order('2001-01-31T21:30:00Z', [[pA, 1, 100]]); // 23:30 on 31 Jan in Cairo: January
    // not sales
    await order('2001-01-10T10:00:00Z', [[pA, 9, 100]], { status: 'PENDING_PAYMENT', payment: 'PENDING' });
    await order('2001-01-11T10:00:00Z', [[pA, 9, 100]], { status: 'CANCELLED', payment: 'CANCELLED' });
    await order('2001-01-12T10:00:00Z', [[pA, 9, 100]], { status: 'REFUNDED', payment: 'REFUNDED' });
    // --- December 2000 (the previous period of the same length, 31 days)
    await order('2000-12-10T10:00:00Z', [[pA, 1, 100]]); // 100, 1 unit
    await order('2000-12-20T10:00:00Z', [[pB, 1, 100]]); // 100, 1 unit
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  describe('the numbers', () => {
    it('counts paid orders placed in the period, and nothing that was pending, cancelled or refunded', async () => {
      const res = await report(JAN);
      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual({ revenue: '750', orders: 4, units: 11, averageOrder: '187.5' });
    });

    it('puts an order on its Cairo day, not its UTC day', async () => {
      const res = await report(JAN);
      const day = (d: string) => res.body.daily.find((x: { date: string }) => x.date === d);
      expect(day('2001-01-31')).toMatchObject({ orders: 1, revenue: '100' }); // 21:30 UTC = 23:30 Cairo
      expect(day('2001-02-01')).toBeUndefined(); // 22:30 UTC = 00:30 on 1 Feb, outside the period
      expect((await report('?from=2001-02-01&to=2001-02-01')).body.summary.orders).toBe(1); // it is counted on 1 Feb
    });

    it('lists every day of the period, with zeros for days without sales', async () => {
      const res = await report(JAN);
      expect(res.body.days).toBe(31);
      expect(res.body.daily).toHaveLength(31);
      expect(res.body.daily[0].date).toBe('2001-01-01');
      expect(res.body.daily[30].date).toBe('2001-01-31');
      expect(res.body.daily.find((d: { date: string }) => d.date === '2001-01-05')).toEqual({ date: '2001-01-05', orders: 2, revenue: '550' });
      expect(res.body.daily.find((d: { date: string }) => d.date === '2001-01-06')).toEqual({ date: '2001-01-06', orders: 0, revenue: '0' });
    });

    it('compares with the period of the same length right before it', async () => {
      const res = await report(JAN);
      expect(res.body.previous).toEqual({ from: '2000-12-01', to: '2000-12-31' });
      expect(res.body.previousSummary).toEqual({ revenue: '200', orders: 2, units: 2, averageOrder: '100' });
      expect(res.body.change).toEqual({ revenue: 275, orders: 100, units: 450, averageOrder: 87.5 });
    });

    it('has no percentage when there is nothing to compare with', async () => {
      const res = await report('?from=2000-12-01&to=2000-12-31');
      expect(res.body.previousSummary.orders).toBe(0);
      expect(res.body.change).toEqual({ revenue: null, orders: null, units: null, averageOrder: null });
    });

    it('is exact with cents', async () => {
      const id = await product('cents');
      await order('2002-03-10T10:00:00Z', [[id, 3, 19.99]]);
      const res = await report('?from=2002-03-01&to=2002-03-31');
      expect(res.body.summary).toMatchObject({ revenue: '59.97', orders: 1, units: 3, averageOrder: '59.97' });
    });
  });

  describe('best sellers and parts that did not sell', () => {
    it('ranks parts by units sold with their revenue, using the Arabic name', async () => {
      const res = await report(JAN);
      const mine = res.body.topProducts.filter((p: { sku: string }) => p.sku.startsWith(`RP-${run}-`));
      expect(mine.map((p: { sku: string; units: number; revenue: string }) => [p.sku, p.units, p.revenue])).toEqual([
        [`RP-${run}-A`, 6, '600'],
        [`RP-${run}-B`, 5, '150'],
      ]);
      expect(mine[0].name).toBe('فلتر زيت');
    });

    it('lists parts with stock that sold nothing, and leaves out parts that sold, are out of stock or are unpublished', async () => {
      const res = await report(JAN);
      const skus = res.body.slowMovers.map((p: { sku: string }) => p.sku);
      expect(skus).toContain(`RP-${run}-slow`);
      expect(skus).not.toContain(`RP-${run}-A`);
      expect(skus).not.toContain(`RP-${run}-B`);
      expect(skus).not.toContain(`RP-${run}-empty`);
      expect(skus).not.toContain(`RP-${run}-hidden`);
      expect(res.body.slowMovers.find((p: { sku: string }) => p.sku === `RP-${run}-slow`)).toMatchObject({ stock: 999_999, name: 'قطعة slow' });
    });

    it('treats a part as slow in a period where it sold nothing, even if it sold in another', async () => {
      const res = await report('?from=2001-03-01&to=2001-03-31'); // nothing was sold in March 2001
      expect(res.body.slowMovers.map((p: { sku: string }) => p.sku)).toEqual(expect.arrayContaining([`RP-${run}-A`, `RP-${run}-slow`]));
    });
  });

  describe('the period', () => {
    it('defaults to the last 30 days', async () => {
      const res = await report('');
      expect(res.status).toBe(200);
      expect(res.body.days).toBe(30);
      expect(res.body.daily).toHaveLength(30);
    });

    it('accepts a single day and a full year, and refuses more', async () => {
      expect((await report('?from=2001-01-05&to=2001-01-05')).body.days).toBe(1);
      expect((await report('?from=2001-01-01&to=2001-12-31')).body.days).toBe(365);
      expect((await report('?from=2000-01-01&to=2000-12-31')).body.days).toBe(366); // a leap year
      expect((await report('?from=2000-01-01&to=2001-01-01')).status).toBe(400);
    });

    it.each([
      ['an end before the start', '?from=2001-02-01&to=2001-01-01'],
      ['a date that does not exist', '?from=2001-02-30&to=2001-03-05'],
      ['text', '?from=yesterday&to=today'],
      ['a time of day', '?from=2001-01-01T00:00:00Z&to=2001-01-31'],
      ['an unknown parameter', '?from=2001-01-01&to=2001-01-31&limit=5'],
    ])('refuses %s', async (_label, qs) => {
      expect((await report(qs)).status).toBe(400);
    });
  });

  it('is for administrators only', async () => {
    expect((await report(JAN, followToken)).status).toBe(403);
    expect((await http().get('/dashboard/reports')).status).toBe(401);
    expect((await report(JAN, customerToken)).status).toBe(403);
    expect((await report(JAN, inventoryToken)).status).toBe(403);
    expect((await report(JAN, managerToken)).status).toBe(200);
  });
});
