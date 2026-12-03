import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { OrdersService } from '../src/orders/orders.service';
import { ORDER_EXPIRY_SETTING } from '../src/orders/order-expiry';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Confirmed orders that nobody shipped or paid within the configured time are cancelled and their reservation is released. */
describe('Order expiry (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let orders: OrdersService;
  const run = randomUUID().slice(0, 8);
  const productIds: string[] = [];
  let seq = 0;
  const HOURS = 3_600_000;
  const NOW = new Date();

  /** A product with `stock` units and an order of `qty` created `ageHours` ago that holds its reservation. */
  async function order(ageHours: number, over: Partial<Prisma.OrderUncheckedCreateInput> = {}, qty = 2) {
    const p = await prisma.product.create({ data: { sku: `EX-${run}-${seq++}`, price: 100, inventory: { create: { stock: 5, reserved: qty } } } });
    productIds.push(p.id);
    const o = await prisma.order.create({
      data: {
        orderNumber: `EX-${run}-${seq++}`, status: 'CONFIRMED', stockHeld: true, paymentStatus: 'PENDING', paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP',
        guestName: 'Secret Name', guestPhone: '01012345678', subtotal: 100 * qty, total: 100 * qty, createdAt: new Date(NOW.getTime() - ageHours * HOURS),
        items: { create: [{ productId: p.id, quantity: qty, unitPrice: 100, subtotal: 100 * qty }] }, ...over,
      },
    });
    return { id: o.id, productId: p.id };
  }
  const setting = (value: unknown) => prisma.systemSetting.upsert({ where: { key: ORDER_EXPIRY_SETTING }, update: { value: value as Prisma.InputJsonValue }, create: { key: ORDER_EXPIRY_SETTING, value: value as Prisma.InputJsonValue } });
  const stockOf = async (productId: string) => {
    const i = await prisma.inventory.findUniqueOrThrow({ where: { productId } });
    return { stock: i.stock, reserved: i.reserved };
  };
  const statusOf = async (id: string) => (await prisma.order.findUniqueOrThrow({ where: { id } })).status;
  // Only the orders this file made count: other leftovers in the test database are older than a day too.
  const mine = async () => (await prisma.order.findMany({ where: { orderNumber: { startsWith: `EX-${run}` } }, select: { id: true, status: true } })).filter((o) => o.status === 'CANCELLED').length;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    orders = app.get(OrdersService);
    await prisma.systemSetting.deleteMany({ where: { key: ORDER_EXPIRY_SETTING } });
  });

  afterEach(async () => {
    await prisma.systemSetting.deleteMany({ where: { key: ORDER_EXPIRY_SETTING } });
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { orderNumber: { startsWith: `EX-${run}` } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.notification.deleteMany({ where: { title: 'Unpaid orders cancelled', createdAt: { gte: NOW } } });
    await app.close();
  });

  it('cancels an overdue order (24 hours by default), releases its reservation and writes who/when and the reason', async () => {
    const overdue = await order(30);
    const fresh = await order(2);
    await orders.expireUnpaidOrders(NOW, 1000);
    expect(await statusOf(overdue.id)).toBe('CANCELLED');
    expect(await prisma.order.findUniqueOrThrow({ where: { id: overdue.id } })).toMatchObject({ stockHeld: false, paymentStatus: 'CANCELLED' });
    expect((await prisma.order.findUniqueOrThrow({ where: { id: overdue.id } })).cancelledAt).toBeInstanceOf(Date);
    expect(await stockOf(overdue.productId)).toEqual({ stock: 5, reserved: 0 });
    const history = await prisma.orderStatusHistory.findMany({ where: { orderId: overdue.id } });
    expect(history.map((h) => h.status)).toEqual(['CANCELLED']);
    expect(history[0].note).toContain('automatically');
    expect(await statusOf(fresh.id)).toBe('CONFIRMED');
    expect(await stockOf(fresh.productId)).toEqual({ stock: 5, reserved: 2 });
  });

  it('leaves alone: paid orders, orders staff took up or shipped, orders without a reservation, and delivery orders waiting for a fee', async () => {
    const kept = [
      await order(40, { paymentStatus: 'PAID' }),
      await order(40, { status: 'PROCESSING' }),
      await order(40, { status: 'SHIPPED', stockHeld: false }),
      await order(40, { stockHeld: false }),
      await order(40, { fulfillmentMethod: 'DELIVERY', deliveryAddress: '1 Street', shippingPending: true }),
    ];
    await orders.expireUnpaidOrders(NOW, 1000);
    for (const k of kept) expect(['CONFIRMED', 'PROCESSING', 'SHIPPED']).toContain(await statusOf(k.id));
    expect(await stockOf(kept[0].productId)).toEqual({ stock: 5, reserved: 2 });
    expect(await stockOf(kept[4].productId)).toEqual({ stock: 5, reserved: 2 });
  });

  it('does a failed-payment order too, and an older PENDING_PAYMENT order', async () => {
    const failed = await order(40, { paymentStatus: 'FAILED' });
    const legacy = await order(40, { status: 'PENDING_PAYMENT' });
    await orders.expireUnpaidOrders(NOW, 1000);
    expect(await statusOf(failed.id)).toBe('CANCELLED');
    expect(await statusOf(legacy.id)).toBe('CANCELLED');
  });

  it('follows the setting: a shorter time, off with 0, and the default for a value that makes no sense', async () => {
    const o = await order(5);
    await orders.expireUnpaidOrders(NOW, 1000);
    expect(await statusOf(o.id)).toBe('CONFIRMED'); // 5h < default 24h
    await setting(6);
    await orders.expireUnpaidOrders(NOW, 1000);
    expect(await statusOf(o.id)).toBe('CONFIRMED'); // 5h < 6h
    await setting(4);
    await orders.expireUnpaidOrders(NOW, 1000);
    expect(await statusOf(o.id)).toBe('CANCELLED');

    const off = await order(500);
    await setting(0);
    expect(await orders.expireUnpaidOrders(NOW, 1000)).toBe(0);
    expect(await statusOf(off.id)).toBe('CONFIRMED');
    await setting('soon');
    await orders.expireUnpaidOrders(NOW, 1000);
    expect(await statusOf(off.id)).toBe('CANCELLED'); // fell back to 24h
  });

  it('releases the stock once when two runs overlap (or staff cancel at the same moment)', async () => {
    const o = await order(40);
    const results = await Promise.all([orders.expireUnpaidOrders(NOW, 1000), orders.expireUnpaidOrders(NOW, 1000), orders.expireUnpaidOrders(NOW, 1000)]);
    expect(await statusOf(o.id)).toBe('CANCELLED');
    expect(await stockOf(o.productId)).toEqual({ stock: 5, reserved: 0 });
    expect(results.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1);
    expect(await mine()).toBeGreaterThanOrEqual(1);
  });

  it('works through a batch at a time, oldest first', async () => {
    const oldest = await order(9000);
    const next = await order(8990);
    expect(await orders.expireUnpaidOrders(NOW, 1)).toBe(1);
    expect(await statusOf(oldest.id)).toBe('CANCELLED');
    expect(await statusOf(next.id)).toBe('CONFIRMED');
  });

  it('tells staff how many, without any contact details', async () => {
    await order(40);
    const since = new Date();
    await orders.expireUnpaidOrders(NOW, 1000);
    const alerts = await prisma.notification.findMany({ where: { title: 'Unpaid orders cancelled', createdAt: { gte: since } } });
    expect(alerts.length).toBeGreaterThanOrEqual(1);
    for (const a of alerts) expect(`${a.title} ${a.body} ${JSON.stringify(a.data)}`).not.toMatch(/Secret Name|01012345678/);
  });
});
