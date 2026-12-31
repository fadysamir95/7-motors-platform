import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { checkoutBody } from './checkout-helper';
import { phoneKey } from '../src/orders/phone';

/**
 * The order workflow: a new order is CONFIRMED and holds its stock; "shipped" is the sale (stock consumed once, counted in
 * revenue, listed in sales history); "cancelled" releases the reservation; "returned" puts the goods back and removes the
 * sale from revenue. Every move is claimed in one transaction, so repeats and races change nothing twice.
 */
describe('Order lifecycle (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  let staff: string;
  let follower: string;
  let customer: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const mint = async () => (await http().post('/cart/session')).body.sessionId as string;
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function user(label: string, roleName?: RoleName) {
    const email = `life-${run}-${label}@example.test`;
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

  /** A product with `stock` units and a CONFIRMED order for `qty` of it (so `qty` is reserved). */
  async function pendingOrder(stock: number, qty: number, phone?: string, method: 'DELIVERY' | 'PICKUP' = 'DELIVERY') {
    const p = await prisma.product.create({ data: { sku: `LC-${run}-${seq++}`, price: 100, inventory: { create: { stock } } } });
    productIds.push(p.id);
    const sessionId = await mint();
    sessionIds.push(sessionId);
    expect((await http().post('/cart/items').set('x-session-id', sessionId).send({ productId: p.id, quantity: qty })).status).toBe(201);
    const res = await http()
      .post('/orders/checkout')
      .set('x-session-id', sessionId)
      .send(await checkoutBody(app.getHttpServer(), { 'x-session-id': sessionId }, { ...(phone ? { guestPhone: phone } : {}), fulfillmentMethod: method, ...(method === 'DELIVERY' ? { deliveryAddress: '12 Test Street, Cairo' } : {}) }));
    expect(res.status).toBe(201);
    return { orderId: res.body.id as string, productId: p.id };
  }

  const setStatus = (orderId: string, status: string) => http().patch(`/orders/${orderId}/status`).set(authed(staff)).send({ status });
  const pay = (orderId: string, status: string) => http().post(`/orders/${orderId}/payment`).set(authed(staff)).send({ status });
  const stockOf = async (productId: string) => {
    const i = await prisma.inventory.findUniqueOrThrow({ where: { productId } });
    return { stock: i.stock, reserved: i.reserved };
  };
  const revenue = async () => Number((await http().get('/dashboard/stats?preset=today').set(authed(staff))).body.sales.revenue);
  const salesStats = async () => (await http().get('/dashboard/stats?preset=today').set(authed(staff))).body.sales;
  const list = async (view: string) => ((await http().get(`/orders?view=${view}&limit=50`).set(authed(staff))).body.items as { id: string }[]).map((o) => o.id);
  const moves = async (productId: string) => {
    const inv = await prisma.inventory.findUniqueOrThrow({ where: { productId } });
    return (await prisma.inventoryMovement.findMany({ where: { inventoryId: inv.id }, orderBy: { createdAt: 'asc' } })).map((m) => `${m.type}:${m.quantity}`);
  };
  const orderOf = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff = await user('staff', 'ADMIN');
    follower = await user('follow', 'ORDER_MANAGER');
    customer = await user('customer');
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { items: { some: { productId: { in: productIds } } } } });
    await prisma.cart.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } }); // inventory and movements cascade
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  describe('validation and access', () => {
    it('rejects an unknown status, one that is not a workflow action, an unknown order and non-staff callers', async () => {
      const { orderId } = await pendingOrder(5, 1);
      for (const status of ['TELEPORTED', 'PAID', 'PROCESSING', 'COMPLETED', 'REFUNDED', 'CONFIRMED']) expect([status, (await setStatus(orderId, status)).status]).toEqual([status, 400]);
      expect((await http().patch('/orders/' + orderId + '/status').set(authed(staff)).send({})).status).toBe(400);
      expect((await setStatus(randomUUID(), 'SHIPPED')).status).toBe(404);
      expect((await http().patch('/orders/' + orderId + '/status').set(authed(customer)).send({ status: 'SHIPPED' })).status).toBe(403);
      expect((await http().patch('/orders/' + orderId + '/status').send({ status: 'SHIPPED' })).status).toBe(401);
      expect((await orderOf(orderId)).status).toBe('CONFIRMED');
    });

    it('refuses a return for an order that has not shipped', async () => {
      const { orderId, productId } = await pendingOrder(5, 1);
      expect((await setStatus(orderId, 'RETURNED')).status).toBe(409);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 1 });
    });
  });

  describe('the order follow-up account (ORDER_MANAGER)', () => {
    const as = (method: 'get' | 'patch' | 'post' | 'put', path: string) => http()[method](path).set(authed(follower));

    it('follows, ships and takes returns, but cannot cancel an order or record a payment', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      expect((await as('get', '/orders?view=active')).status).toBe(200);
      expect((await as('get', `/orders/${orderId}`)).status).toBe(200);
      expect((await as('patch', `/orders/${orderId}/status`).send({ status: 'CANCELLED' })).status).toBe(403);
      expect((await as('post', `/orders/${orderId}/payment`).send({ status: 'PAID' })).status).toBe(403);
      expect(await orderOf(orderId)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PENDING' });
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 2 });
      expect((await as('patch', `/orders/${orderId}/status`).send({ status: 'SHIPPED' })).status).toBe(200);
      expect((await as('patch', `/orders/${orderId}/status`).send({ status: 'RETURNED' })).status).toBe(200);
    });

    it('is closed to reports, the money overview, customers and stock', async () => {
      for (const path of ['/dashboard/reports', '/dashboard/overview', '/customers', '/inventory']) {
        expect([path, (await as('get', path)).status]).toEqual([path, 403]);
      }
      expect((await as('get', '/dashboard/stats?preset=today')).body.sales).toBeNull();
    });
  });

  describe('a new order', () => {
    it('is CONFIRMED, holds its stock and is in the active list, not in sales, returns or cancelled', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      expect(await orderOf(orderId)).toMatchObject({ status: 'CONFIRMED', stockHeld: true, paymentStatus: 'PENDING' });
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 2 });
      expect(await list('active')).toContain(orderId);
      for (const v of ['sales', 'returns', 'cancelled']) expect(await list(v)).not.toContain(orderId);
    });

    it('answers an unknown view with nothing instead of everything', async () => {
      await pendingOrder(5, 1);
      expect(await list('nonsense')).toEqual([]);
    });
  });

  describe('shipping (the sale)', () => {
    it('changes the status, consumes the reservation once, records who and when, and moves the order to sales history', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      const res = await setStatus(orderId, 'SHIPPED');
      expect(res.status).toBe(200);
      const order = await orderOf(orderId);
      expect(order).toMatchObject({ status: 'SHIPPED', stockHeld: false, paymentStatus: 'PENDING' }); // payment is not touched
      expect(order.shippedAt).toBeInstanceOf(Date);
      expect(order.shippedBy).toBeTruthy();
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
      expect(await moves(productId)).toEqual(['OUT:2']);
      expect(await list('sales')).toContain(orderId);
      expect(await list('active')).not.toContain(orderId);
    });

    it('counts the order in revenue, and the dashboard shows it straight away', async () => {
      const before = await salesStats();
      const { orderId } = await pendingOrder(5, 3); // 3 x 100
      expect(Number((await salesStats()).revenue)).toBe(Number(before.revenue)); // placing an order is not a sale
      await setStatus(orderId, 'SHIPPED');
      const after = await salesStats();
      expect(Number(after.revenue) - Number(before.revenue)).toBe(300);
      expect(after.shippedOrders - before.shippedOrders).toBe(1);
      expect(Number(after.netRevenue)).toBe(Number(after.revenue));
    });

    it('twice (one after another, or many at once) counts the sale and takes the stock only once', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      const before = await revenue();
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(200);
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(409);
      const other = await pendingOrder(5, 2);
      const results = await Promise.all(Array.from({ length: 6 }, () => setStatus(other.orderId, 'SHIPPED')));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(5);
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
      expect(await stockOf(other.productId)).toEqual({ stock: 3, reserved: 0 });
      expect(await revenue()).toBe(before + 400);
    });

    it('cannot be undone by cancelling: a shipped order cannot be cancelled', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      await setStatus(orderId, 'SHIPPED');
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(409);
      expect((await orderOf(orderId)).status).toBe('SHIPPED');
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
    });

    it('rolls back when the reserved stock does not add up', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      await prisma.inventory.update({ where: { productId }, data: { reserved: 0 } }); // simulate a manual stock edit
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(409);
      expect(await orderOf(orderId)).toMatchObject({ status: 'CONFIRMED', stockHeld: true });
      expect((await orderOf(orderId)).shippedAt).toBeNull();
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
    });
  });

  describe('cancelling', () => {
    it('releases the reservation, records who and when, and keeps the order out of sales and revenue', async () => {
      const before = await revenue();
      const { orderId, productId } = await pendingOrder(5, 2);
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(200);
      const order = await orderOf(orderId);
      expect(order).toMatchObject({ status: 'CANCELLED', stockHeld: false, paymentStatus: 'CANCELLED' });
      expect(order.cancelledAt).toBeInstanceOf(Date);
      expect(order.cancelledBy).toBeTruthy();
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
      expect(await moves(productId)).toEqual(['RELEASE:2']);
      expect(await list('sales')).not.toContain(orderId);
      expect(await list('active')).not.toContain(orderId);
      expect(await list('cancelled')).toContain(orderId);
      expect(await revenue()).toBe(before);
    });

    it('makes the part available to buy again', async () => {
      const { orderId, productId } = await pendingOrder(2, 2);
      const sid = await mint();
      sessionIds.push(sid);
      expect((await http().post('/cart/items').set('x-session-id', sid).send({ productId, quantity: 1 })).status).toBe(409); // all reserved
      await setStatus(orderId, 'CANCELLED');
      expect((await http().post('/cart/items').set('x-session-id', sid).send({ productId, quantity: 1 })).status).toBe(201);
    });

    it('twice (one after another, or many at once) releases the stock only once', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      await prisma.inventory.update({ where: { productId }, data: { reserved: 3 } }); // another order holds 1 more unit
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(200);
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(409);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 1 });
      const other = await pendingOrder(5, 2);
      await prisma.inventory.update({ where: { productId: other.productId }, data: { reserved: 3 } });
      const results = await Promise.all(Array.from({ length: 6 }, () => setStatus(other.orderId, 'CANCELLED')));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await stockOf(other.productId)).toEqual({ stock: 5, reserved: 1 });
    });

    it('cannot be followed by shipping, and a cancelled order cannot be cancelled by a payment event either', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      await setStatus(orderId, 'CANCELLED');
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(409);
      expect((await pay(orderId, 'CANCELLED')).status).toBe(409);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
      expect((await orderOf(orderId)).shippedAt).toBeNull();
    });

    it('keeps an already paid order PAID, says a refund is due, and alerts staff (never marks it refunded by itself)', async () => {
      const { orderId } = await pendingOrder(5, 1);
      expect((await pay(orderId, 'PAID')).status).toBe(201);
      expect(await orderOf(orderId)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' }); // paying does not change the workflow
      expect((await pay(orderId, 'PAID')).status).toBe(409);
      await setStatus(orderId, 'CANCELLED');
      expect(await orderOf(orderId)).toMatchObject({ status: 'CANCELLED', paymentStatus: 'PAID' });
      const history = await prisma.orderStatusHistory.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
      expect(history[history.length - 1].note).toContain('Refund required');
      expect(await prisma.notification.count({ where: { type: 'SYSTEM', title: 'Refund required', data: { path: ['orderId'], equals: orderId } } })).toBe(1);
      // staff record the refund afterwards, once
      expect((await pay(orderId, 'REFUNDED')).status).toBe(201);
      expect((await orderOf(orderId)).paymentStatus).toBe('REFUNDED');
      expect((await pay(orderId, 'REFUNDED')).status).toBe(409);
    });

    it('records a failed payment without touching stock or the order status', async () => {
      const { orderId, productId } = await pendingOrder(4, 1);
      expect((await pay(orderId, 'FAILED')).status).toBe(201);
      expect(await orderOf(orderId)).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'FAILED' });
      expect(await stockOf(productId)).toEqual({ stock: 4, reserved: 1 });
      expect((await pay(orderId, 'PENDING')).status).toBe(400);
      expect((await pay(orderId, 'REFUNDED')).status).toBe(409); // only cancelled or returned orders
    });
  });

  describe('returning', () => {
    async function shipped(stock: number, qty: number, phone?: string) {
      const o = await pendingOrder(stock, qty, phone);
      expect((await setStatus(o.orderId, 'SHIPPED')).status).toBe(200);
      return o;
    }

    it('moves the order from sales history to returns, restores the stock and takes the sale out of revenue', async () => {
      const { orderId, productId } = await shipped(5, 2);
      const before = await salesStats();
      expect((await setStatus(orderId, 'RETURNED')).status).toBe(200);
      const order = await orderOf(orderId);
      expect(order.status).toBe('RETURNED');
      expect(order.returnedAt).toBeInstanceOf(Date);
      expect(order.returnedBy).toBeTruthy();
      expect(order.shippedAt).toBeInstanceOf(Date); // the original shipping time is kept
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
      expect(await moves(productId)).toEqual(['OUT:2', 'IN:2']);
      expect(await list('returns')).toContain(orderId);
      expect(await list('sales')).not.toContain(orderId);
      const after = await salesStats();
      expect(Number(before.revenue) - Number(after.revenue)).toBe(200);
      expect(after.returns.orders - before.returns.orders).toBe(1);
      expect(Number(after.returns.amount) - Number(before.returns.amount)).toBe(200);
      expect(Number(after.grossRevenue)).toBe(Number(before.grossRevenue)); // sales before returns do not change
      expect(Number(after.netRevenue)).toBe(Number(after.grossRevenue) - Number(after.returns.amount));
    });

    it('twice (one after another, or many at once) restores the stock and reverses the revenue only once', async () => {
      const { orderId, productId } = await shipped(5, 2);
      expect((await setStatus(orderId, 'RETURNED')).status).toBe(200);
      expect((await setStatus(orderId, 'RETURNED')).status).toBe(409);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
      const other = await shipped(5, 2);
      const before = await revenue();
      const results = await Promise.all(Array.from({ length: 6 }, () => setStatus(other.orderId, 'RETURNED')));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await stockOf(other.productId)).toEqual({ stock: 5, reserved: 0 });
      expect(await revenue()).toBe(before - 200);
    });

    it('cannot be cancelled or shipped again afterwards', async () => {
      const { orderId } = await shipped(5, 1);
      await setStatus(orderId, 'RETURNED');
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(409);
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(409);
    });

    it('flags a returned order that was paid as needing a refund, and keeps it PAID', async () => {
      const { orderId } = await pendingOrder(5, 1);
      await pay(orderId, 'PAID');
      await setStatus(orderId, 'SHIPPED');
      await setStatus(orderId, 'RETURNED');
      expect(await orderOf(orderId)).toMatchObject({ status: 'RETURNED', paymentStatus: 'PAID' });
      const history = await prisma.orderStatusHistory.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
      expect(history.map((h) => h.status)).toEqual(['CONFIRMED', 'CONFIRMED', 'SHIPPED', 'RETURNED']);
      expect(history[3].note).toContain('Refund required');
    });
  });

  describe('delivery by the shipping company and branch pickup', () => {
    it('a delivery order is shipped first, then delivered (stock taken once, still a sale)', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      const early = await setStatus(orderId, 'DELIVERED');
      expect(early.status).toBe(409); // must ship first
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 2 });
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(200);
      expect(await list('shipping')).toContain(orderId);
      expect((await setStatus(orderId, 'DELIVERED')).status).toBe(200);
      expect(await list('shipping')).not.toContain(orderId);
      expect(await list('sales')).toContain(orderId);
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
      const o = await orderOf(orderId);
      expect(o.status).toBe('DELIVERED');
      expect(o.deliveredAt).not.toBeNull();
      expect(o.deliveredBy).not.toBeNull();
      expect(await moves(productId)).toEqual(['OUT:2']);
      expect((await setStatus(orderId, 'DELIVERED')).status).toBe(409); // twice
    });

    it('a delivered order can still be returned: the goods go back and the sale leaves revenue', async () => {
      const { orderId, productId } = await pendingOrder(5, 1);
      await setStatus(orderId, 'SHIPPED');
      await setStatus(orderId, 'DELIVERED');
      expect((await setStatus(orderId, 'RETURNED')).status).toBe(200);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
      expect(await list('returns')).toContain(orderId);
    });

    it('a pickup order is delivered directly (no shipping): stock taken once, counted as a sale, not in the shipping list', async () => {
      const { orderId, productId } = await pendingOrder(5, 1, undefined, 'PICKUP');
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(409);
      expect((await setStatus(orderId, 'DELIVERED')).status).toBe(200);
      expect(await stockOf(productId)).toEqual({ stock: 4, reserved: 0 });
      const o = await orderOf(orderId);
      expect(o.status).toBe('DELIVERED');
      expect(o.shippedAt).not.toBeNull(); // revenue reads this day
      expect(o.deliveredAt).not.toBeNull();
      expect(await list('sales')).toContain(orderId);
      expect(await list('shipping')).not.toContain(orderId);
      expect((await setStatus(orderId, 'DELIVERED')).status).toBe(409);
      expect(await moves(productId)).toEqual(['OUT:1']);
    });

    it('simultaneous delivery clicks on a pickup order take the stock once', async () => {
      const { orderId, productId } = await pendingOrder(5, 1, undefined, 'PICKUP');
      const res = await Promise.all([1, 2, 3].map(() => setStatus(orderId, 'DELIVERED')));
      expect(res.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await stockOf(productId)).toEqual({ stock: 4, reserved: 0 });
    });

    it('a cancelled order cannot be delivered', async () => {
      const { orderId } = await pendingOrder(5, 1, undefined, 'PICKUP');
      await setStatus(orderId, 'CANCELLED');
      expect((await setStatus(orderId, 'DELIVERED')).status).toBe(409);
    });
  });

  describe('history and the customer', () => {
    it('writes every change (and only the allowed ones) to the order history', async () => {
      const { orderId } = await pendingOrder(5, 1);
      await setStatus(orderId, 'SHIPPED');
      await setStatus(orderId, 'CANCELLED'); // refused: must not be recorded
      await setStatus(orderId, 'RETURNED');
      const history = await prisma.orderStatusHistory.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
      expect(history.map((h) => h.status)).toEqual(['CONFIRMED', 'SHIPPED', 'RETURNED']);
    });

    it('keeps cancelled and returned orders in the customer history, and counts only shipped sales as spending', async () => {
      const phone = '010' + String(Math.floor(10_000_000 + Math.random() * 89_999_999));
      const cancelled = await pendingOrder(5, 1, phone);
      await setStatus(cancelled.orderId, 'CANCELLED');
      const returned = await pendingOrder(5, 1, phone);
      await setStatus(returned.orderId, 'SHIPPED');
      await setStatus(returned.orderId, 'RETURNED');
      const sold = await pendingOrder(5, 2, phone);
      await setStatus(sold.orderId, 'SHIPPED');
      const open = await pendingOrder(5, 1, phone);

      const res = await http().get('/customers/history').query({ key: phoneKey(phone) }).set(authed(staff));
      expect(res.status).toBe(200);
      const byId = new Map<string, string>(res.body.timeline.filter((e: { type: string }) => e.type === 'order').map((o: { id: string; status: string }) => [o.id, o.status]));
      expect(byId.get(cancelled.orderId)).toBe('CANCELLED');
      expect(byId.get(returned.orderId)).toBe('RETURNED');
      expect(byId.get(sold.orderId)).toBe('SHIPPED');
      expect(byId.get(open.orderId)).toBe('CONFIRMED');
      expect(Number(res.body.stats.totalSpent)).toBe(200); // only the order that shipped and was kept
    });
  });
});
