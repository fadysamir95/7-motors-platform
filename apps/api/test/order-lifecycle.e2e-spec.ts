import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { checkoutBody } from './checkout-helper';

/** P0-5 regression tests: order status changes follow the state machine and move stock exactly once. */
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

  /** A product with `stock` units and a PENDING_PAYMENT order for `qty` of it (so `qty` is reserved). */
  async function pendingOrder(stock: number, qty: number) {
    const p = await prisma.product.create({ data: { sku: `LC-${run}-${seq++}`, price: 100, inventory: { create: { stock } } } });
    productIds.push(p.id);
    const sessionId = await mint();
    sessionIds.push(sessionId);
    expect((await http().post('/cart/items').set('x-session-id', sessionId).send({ productId: p.id, quantity: qty })).status).toBe(201);
    const res = await http()
      .post('/orders/checkout')
      .set('x-session-id', sessionId)
      .send(await checkoutBody(app.getHttpServer(), { 'x-session-id': sessionId }));
    expect(res.status).toBe(201);
    return { orderId: res.body.id as string, productId: p.id };
  }

  const setStatus = (orderId: string, status: string) => http().patch(`/orders/${orderId}/status`).set(authed(staff)).send({ status });
  const pay = (orderId: string, status: string) => http().post(`/orders/${orderId}/payment`).set(authed(staff)).send({ status });
  const stockOf = async (productId: string) => {
    const i = await prisma.inventory.findUniqueOrThrow({ where: { productId } });
    return { stock: i.stock, reserved: i.reserved };
  };
  const orderOf = (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff = await user('staff', 'ORDER_MANAGER');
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
    it('rejects an unknown status, an unknown order and non-staff callers', async () => {
      const { orderId } = await pendingOrder(5, 1);
      expect((await setStatus(orderId, 'TELEPORTED')).status).toBe(400);
      expect((await http().patch(`/orders/${orderId}/status`).set(authed(staff)).send({})).status).toBe(400);
      expect((await setStatus(randomUUID(), 'PAID')).status).toBe(404);
      expect((await http().patch(`/orders/${orderId}/status`).set(authed(customer)).send({ status: 'PAID' })).status).toBe(403);
      expect((await http().patch(`/orders/${orderId}/status`).send({ status: 'PAID' })).status).toBe(401);
      expect((await orderOf(orderId)).status).toBe('PENDING_PAYMENT');
    });

    it('refuses transitions the flow does not allow', async () => {
      const { orderId } = await pendingOrder(5, 1);
      expect((await setStatus(orderId, 'SHIPPED')).status).toBe(409);
      expect((await setStatus(orderId, 'DELIVERED')).status).toBe(409);
      expect((await setStatus(orderId, 'PENDING_PAYMENT')).status).toBe(409);
      expect((await orderOf(orderId)).status).toBe('PENDING_PAYMENT');
    });
  });

  describe('paying', () => {
    it('consumes stock exactly once and records the movement', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 2 });

      expect((await setStatus(orderId, 'PAID')).status).toBe(200);
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
      expect((await orderOf(orderId)).paymentStatus).toBe('PAID');

      expect((await setStatus(orderId, 'PAID')).status).toBe(409);
      expect((await pay(orderId, 'PAID')).status).toBe(409);
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });

      const inv = await prisma.inventory.findUniqueOrThrow({ where: { productId } });
      const moves = await prisma.inventoryMovement.findMany({ where: { inventoryId: inv.id } });
      expect(moves.map((m) => `${m.type}:${m.quantity}`)).toEqual(['OUT:2']);
    });

    it('lets only one of many simultaneous PAID requests through', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      const results = await Promise.all(Array.from({ length: 6 }, (_, i) => (i % 2 ? pay(orderId, 'PAID') : setStatus(orderId, 'PAID'))));
      expect(results.filter((r) => r.status === 200 || r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(5);
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
    });

    it('confirms through the payment endpoint and validates its input', async () => {
      const { orderId, productId } = await pendingOrder(4, 1);
      expect((await pay(orderId, 'PENDING')).status).toBe(400);
      expect((await pay(orderId, 'NOPE')).status).toBe(400);
      const res = await pay(orderId, 'PAID');
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ status: 'PAID', paymentStatus: 'PAID' });
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
    });

    it('records a failed payment without touching stock, and the order can still be paid later', async () => {
      const { orderId, productId } = await pendingOrder(4, 1);
      expect((await pay(orderId, 'FAILED')).status).toBe(201);
      expect(await orderOf(orderId)).toMatchObject({ status: 'PENDING_PAYMENT', paymentStatus: 'FAILED' });
      expect(await stockOf(productId)).toEqual({ stock: 4, reserved: 1 });
      expect((await pay(orderId, 'PAID')).status).toBe(201);
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
      expect((await pay(orderId, 'FAILED')).status).toBe(409);
    });
  });

  describe('cancelling and refunding', () => {
    it('releases the reservation when an unpaid order is cancelled, once', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(200);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
      expect((await orderOf(orderId)).paymentStatus).toBe('CANCELLED');
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(409);
      expect((await setStatus(orderId, 'PAID')).status).toBe(409);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
    });

    it('puts the goods back in stock when a paid order is cancelled before shipping', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      await setStatus(orderId, 'PAID');
      await setStatus(orderId, 'PROCESSING');
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(200);
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
      expect((await orderOf(orderId)).paymentStatus).toBe('REFUNDED');
      expect((await setStatus(orderId, 'REFUNDED')).status).toBe(409);
      const inv = await prisma.inventory.findUniqueOrThrow({ where: { productId } });
      const moves = await prisma.inventoryMovement.findMany({ where: { inventoryId: inv.id }, orderBy: { createdAt: 'asc' } });
      expect(moves.map((m) => `${m.type}:${m.quantity}`)).toEqual(['OUT:2', 'IN:2']);
    });

    it('does not restock a refund after the order has shipped', async () => {
      const { orderId, productId } = await pendingOrder(5, 2);
      for (const s of ['PAID', 'PROCESSING', 'SHIPPED']) expect((await setStatus(orderId, s)).status).toBe(200);
      expect((await setStatus(orderId, 'CANCELLED')).status).toBe(409);
      expect((await setStatus(orderId, 'REFUNDED')).status).toBe(200);
      expect(await stockOf(productId)).toEqual({ stock: 3, reserved: 0 });
      expect((await orderOf(orderId)).paymentStatus).toBe('REFUNDED');
    });

    it('refunds through the payment endpoint like a status change', async () => {
      const { orderId, productId } = await pendingOrder(5, 1);
      await pay(orderId, 'PAID');
      expect((await pay(orderId, 'REFUNDED')).status).toBe(201);
      expect(await orderOf(orderId)).toMatchObject({ status: 'REFUNDED', paymentStatus: 'REFUNDED' });
      expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
    });

    it('writes every change to the order history', async () => {
      const { orderId } = await pendingOrder(5, 1);
      await setStatus(orderId, 'PAID');
      await setStatus(orderId, 'PROCESSING');
      await setStatus(orderId, 'SHIPPED'); // allowed
      await setStatus(orderId, 'PAID'); // refused: must not be recorded
      const history = await prisma.orderStatusHistory.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
      expect(history.map((h) => h.status)).toEqual(['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED']);
    });
  });

  it('rolls the status change back when the reserved stock does not add up', async () => {
    const { orderId, productId } = await pendingOrder(5, 2);
    await prisma.inventory.update({ where: { productId }, data: { reserved: 0 } }); // simulate a manual stock edit
    expect((await setStatus(orderId, 'PAID')).status).toBe(409);
    expect((await orderOf(orderId)).status).toBe('PENDING_PAYMENT');
    expect(await stockOf(productId)).toEqual({ stock: 5, reserved: 0 });
  });
});
