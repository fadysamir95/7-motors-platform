import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { OrderStatus, PaymentStatus, RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/**
 * Dashboard statistics. Orders sit in January 2001 and December 2000 (Cairo is UTC+2 in winter) so nothing else in
 * the database falls in the periods under test.
 */
describe('Dashboard stats (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const orderIds: string[] = [];
  const productIds: string[] = [];
  const bookingIds: string[] = [];
  const categoryIds: string[] = [];
  let orderToken: string;
  let followToken: string;
  let serviceToken: string;
  let inventoryToken: string;
  let customerToken: string;
  let seq = 0;
  let pA: string;
  let pB: string;
  const JAN = 'preset=custom&from=2001-01-01&to=2001-01-31';

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const stats = (qs: string, token = orderToken) => http().get(`/dashboard/stats?${qs}`).set(authed(token));

  async function user(label: string, roleName?: RoleName) {
    const email = `st-${run}-${label}@example.test`;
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

  async function product(label: string, stock = 5, inv: { lowStockThreshold?: number; lowStockIgnored?: boolean } = {}) {
    const p = await prisma.product.create({
      data: {
        sku: `ST-${run}-${label}`,
        price: 100,
        isPublished: true,
        inventory: { create: { stock, ...inv } },
        translations: { create: [{ locale: 'ar', name: `قطعة ${label}` }] },
        images: { create: [{ url: `/uploads/parts/${label}.png`, sortOrder: 0 }] },
      },
    });
    productIds.push(p.id);
    return p.id;
  }

  async function order(at: string, lines: [string, number, number][], opts: { status?: OrderStatus; payment?: PaymentStatus } = {}) {
    const total = lines.reduce((s, [, q, u]) => s + q * u, 0);
    const o = await prisma.order.create({
      data: {
        orderNumber: `STT-${run}-${seq++}`,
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
  }

  const booking = async (date: string, status: 'PENDING_CONFIRMATION' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED') => {
    const b = await prisma.serviceBooking.create({
      data: { bookingRef: `ST-${run}-${seq++}`, fullName: 'x', phone: '01000000000', licenseNumber: `ST${run}`, date: new Date(date), startTime: '10:00', endTime: '11:00', status },
    });
    bookingIds.push(b.id);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    orderToken = await user('order', 'ADMIN');
    followToken = await user('follow', 'ORDER_MANAGER');
    serviceToken = await user('service', 'SERVICE_MANAGER');
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
    customerToken = await user('customer');
    pA = await product('A');
    pB = await product('B');

    await order('2001-01-05T10:00:00Z', [[pA, 3, 100], [pB, 1, 50]]); // 350
    await order('2001-01-05T12:00:00Z', [[pA, 2, 100]]); // 200
    await order('2001-01-20T09:00:00Z', [[pB, 4, 25]]); // 100
    await order('2001-01-31T22:30:00Z', [[pA, 1, 100]]); // 00:30 on 1 Feb in Cairo: not January
    await order('2001-01-31T21:30:00Z', [[pA, 1, 100]]); // 23:30 on 31 Jan in Cairo: January
    await order('2001-01-10T10:00:00Z', [[pA, 9, 100]], { status: 'PENDING_PAYMENT', payment: 'PENDING' });
    await order('2001-01-11T10:00:00Z', [[pA, 9, 100]], { status: 'CANCELLED', payment: 'CANCELLED' });
    await order('2001-01-12T10:00:00Z', [[pA, 9, 100]], { status: 'REFUNDED', payment: 'REFUNDED' });
    await order('2000-12-10T10:00:00Z', [[pA, 1, 100]]);
    await order('2000-12-20T10:00:00Z', [[pB, 1, 100]]);

    await booking('2001-01-08', 'PENDING_CONFIRMATION');
    await booking('2001-01-08', 'CONFIRMED');
    await booking('2001-01-09', 'COMPLETED');
    await booking('2001-01-09', 'CANCELLED');
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { id: { in: bookingIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.productCategory.deleteMany({ where: { id: { in: categoryIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('counts only paid orders, on their Cairo day, and compares with the period right before', async () => {
    const res = await stats(JAN);
    expect(res.status).toBe(200);
    const s = res.body.sales;
    expect(res.body.period).toMatchObject({ from: '2001-01-01', to: '2001-01-31', days: 31, bucket: 'day', previous: { from: '2000-12-01', to: '2000-12-31' } });
    expect(s).toMatchObject({ revenue: '750', orders: 4, units: 11, averageOrder: '187.5', shippingFees: '0' });
    expect(s.previous).toMatchObject({ revenue: '200', orders: 2, units: 2 });
    expect(s.change.revenue).toBe(275);
    expect(s.change.orders).toBe(100);
  });

  it('breaks the orders of the period down by status, including open, cancelled and older refunded orders', async () => {
    const s = (await stats(JAN)).body.sales;
    expect(s.ordersByStatus).toEqual({ SHIPPED: 4, PENDING_PAYMENT: 1, CANCELLED: 1, REFUNDED: 1 });
    expect(s.shippedOrders).toBe(4);
    expect(s.pendingOrders).toBe(1);
    expect(s.cancelledOrders).toBe(1);
  });

  it('draws a point for every day, empty days included', async () => {
    const { series } = (await stats(JAN)).body.sales;
    expect(series).toHaveLength(31);
    expect(series[0]).toEqual({ start: '2001-01-01', orders: 0, revenue: '0' });
    expect(series.find((p: { start: string }) => p.start === '2001-01-05')).toEqual({ start: '2001-01-05', orders: 2, revenue: '550' });
    expect(series[30]).toEqual({ start: '2001-01-31', orders: 1, revenue: '100' });
  });

  it('groups by week (Monday start) and by month', async () => {
    const weeks = (await stats(`${JAN}&bucket=week`)).body.sales.series;
    expect(weeks.map((w: { start: string }) => w.start)).toEqual(['2001-01-01', '2001-01-08', '2001-01-15', '2001-01-22', '2001-01-29']);
    expect(weeks.map((w: { orders: number }) => w.orders)).toEqual([2, 0, 1, 0, 1]);
    const months = (await stats(`${JAN}&bucket=month`)).body.sales.series;
    expect(months).toEqual([{ start: '2001-01-01', orders: 4, revenue: '750' }]);
  });

  it('picks a coarser bucket for a long period when none is asked for', async () => {
    const res = await stats('preset=custom&from=2000-01-01&to=2000-12-31');
    expect(res.body.period.bucket).toBe('month');
    expect(res.body.sales.series).toHaveLength(12);
  });

  it('ranks best sellers by units and by revenue, with the first photo', async () => {
    const s = (await stats(JAN)).body.sales;
    expect(s.topByUnits.map((p: { sku: string }) => p.sku)).toEqual([`ST-${run}-A`, `ST-${run}-B`]);
    expect(s.topByUnits[0]).toMatchObject({ units: 6, revenue: '600', name: 'قطعة A', image: '/uploads/parts/A.png' });
    expect(s.topByRevenue.map((p: { sku: string }) => p.sku)).toEqual([`ST-${run}-A`, `ST-${run}-B`]);
    expect(s.topByRevenue[1]).toMatchObject({ units: 5, revenue: '150' });
  });

  it('sums sales by the category of the part, keeps parts without one as a row with no id, and counts only sales', async () => {
    const category = await prisma.productCategory.create({
      data: { slug: `st-${run}-cat`, translations: { create: [{ locale: 'ar', name: 'فئة ب' }, { locale: 'en', name: 'Category B' }] } },
    });
    categoryIds.push(category.id);
    await prisma.product.update({ where: { id: pB }, data: { categoryId: category.id } });
    const rows = (await stats(JAN)).body.sales.salesByCategory;
    // A has no category (600 over 6 units); B is in the category (150 over 5 units); the open, cancelled and refunded orders do not count.
    expect(rows).toEqual([
      { id: null, slug: null, nameAr: null, nameEn: null, units: 6, revenue: '600' },
      { id: category.id, slug: `st-${run}-cat`, nameAr: 'فئة ب', nameEn: 'Category B', units: 5, revenue: '150' },
    ]);
    await prisma.product.update({ where: { id: pB }, data: { categoryId: null } });
  });

  it('keeps an empty period empty instead of failing', async () => {
    const s = (await stats('preset=custom&from=1999-01-01&to=1999-01-03')).body.sales;
    expect(s).toMatchObject({ revenue: '0', orders: 0, averageOrder: '0', units: 0, ordersByStatus: {}, topByUnits: [], salesByCategory: [] });
    expect(s.series).toHaveLength(3);
    expect(s.change.revenue).toBeNull();
  });

  it('resolves the presets in Cairo days', async () => {
    const p = async (preset: string) => (await stats(`preset=${preset}`)).body.period;
    const today = await p('today');
    expect(today.from).toBe(today.to);
    expect(today.from).toBe(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()));
    const yesterday = await p('yesterday');
    expect(yesterday.from).toBe(yesterday.to);
    expect(Date.parse(today.from) - Date.parse(yesterday.from)).toBe(86_400_000);
    expect((await p('7d')).days).toBe(7);
    expect((await p('30d')).days).toBe(30);
    expect((await p('month')).from.endsWith('-01')).toBe(true);
    const last = await p('lastMonth');
    expect(last.from.endsWith('-01')).toBe(true);
    expect(Date.parse((await p('month')).from) - Date.parse(last.to)).toBe(86_400_000);
    expect((await p('year')).from.endsWith('-01-01')).toBe(true);
    expect((await stats('')).body.period.preset).toBe('30d');
  });

  it('refuses a bad period', async () => {
    for (const qs of ['preset=forever', 'preset=custom', 'preset=custom&from=2001-01-01', 'preset=custom&from=2001-02-01&to=2001-01-01', 'preset=custom&from=2001-02-30&to=2001-03-01', 'preset=custom&from=1999-01-01&to=2001-01-01', `${JAN}&bucket=hour`]) {
      expect([qs, (await stats(qs)).status]).toEqual([qs, 400]);
    }
  });

  describe('bookings and alerts', () => {
    it('gives service staff the booking counts for today, the period and what is coming', async () => {
      const res = await stats(JAN, serviceToken);
      expect(res.body.bookings.period).toEqual({ total: 4, awaiting: 1, confirmed: 1, completed: 1, cancelled: 1 });
      expect(res.body.bookings.today.total).toEqual(expect.any(Number));
      expect(res.body.bookings.upcoming).toEqual(expect.any(Number));
      expect(res.body.alerts.bookingsAwaitingConfirmation).toBeGreaterThanOrEqual(1);
    });

    it('counts low and empty stock for inventory staff', async () => {
      const before = (await stats(JAN, inventoryToken)).body.alerts;
      await product('low', 2); // default threshold 2
      await product('zero', 0);
      const after = (await stats(JAN, inventoryToken)).body.alerts;
      expect(after.lowStock).toBe(before.lowStock + 1);
      expect(after.outOfStock).toBe(before.outOfStock + 1);
    });

    it('uses each part\'s own level and leaves out parts whose warning is ignored (they count only when empty)', async () => {
      const before = (await stats(JAN, inventoryToken)).body.alerts;
      await product('own', 8, { lowStockThreshold: 10 }); // low
      await product('above', 3); // above the default 2: not low
      await product('ign', 1, { lowStockIgnored: true }); // ignored: not low
      await product('ignzero', 0, { lowStockIgnored: true }); // ignored but empty: out
      const after = (await stats(JAN, inventoryToken)).body.alerts;
      expect(after.lowStock).toBe(before.lowStock + 1);
      expect(after.outOfStock).toBe(before.outOfStock + 1);
    });
  });

  describe('who sees what', () => {
    it('shows each role only its own sections', async () => {
      const orders = (await stats(JAN, orderToken)).body;
      expect(orders.sales).not.toBeNull();

      // The order follow-up account gets no money figures.
      const follow = (await stats(JAN, followToken)).body;
      expect(follow.sales).toBeNull();
      expect(follow.bookings).toBeNull();
      expect(follow.alerts.ordersAwaitingPayment).toBeNull();

      const service = (await stats(JAN, serviceToken)).body;
      expect(service.sales).toBeNull();
      expect(service.bookings).not.toBeNull();

      const inventory = (await stats(JAN, inventoryToken)).body;
      expect(inventory.sales).toBeNull();
      expect(inventory.bookings).toBeNull();
      expect(inventory.alerts.ordersAwaitingPayment).toBeNull();
    });

    it('is closed to the public and to customers', async () => {
      expect((await http().get('/dashboard/stats')).status).toBe(401);
      expect((await stats(JAN, customerToken)).status).toBe(403);
    });
  });
});
