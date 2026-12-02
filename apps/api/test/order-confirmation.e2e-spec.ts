import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { confirmationToken } from '../src/orders/order-token';
import { createTestApp } from './create-test-app';
import { placeCheckout } from './checkout-helper';

/** P0-7 regression tests: the buyer (account owner or guest with the token) can read a safe order summary, nobody else can. */
describe('Order confirmation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  let ownerToken: string;
  let otherToken: string;
  let staffToken: string;
  let productId: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const mint = async () => (await http().post('/cart/session')).body.sessionId as string;
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function user(label: string, roleName?: RoleName) {
    const email = `conf-${run}-${label}@example.test`;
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

  const body = { paymentMethod: 'CASH', fulfillmentMethod: 'DELIVERY', deliveryAddress: '1 Test Street', notes: 'internal-note', guestName: 'Guest Buyer', guestPhone: '01012345678' };

  async function guestOrder() {
    const sessionId = await mint();
    sessionIds.push(sessionId);
    await http().post('/cart/items').set('x-session-id', sessionId).send({ productId, quantity: 2 });
    const res = await placeCheckout(app.getHttpServer(), { 'x-session-id': sessionId }, body);
    expect(res.status).toBe(201);
    return res.body as { id: string; confirmationToken: string };
  }

  async function userOrder(token: string) {
    await http().post('/cart/items').set(authed(token)).send({ productId, quantity: 1 });
    const res = await placeCheckout(app.getHttpServer(), authed(token), body);
    expect(res.status).toBe(201);
    return res.body as { id: string; confirmationToken: string };
  }

  const confirmation = (id: string) => http().get(`/orders/${id}/confirmation`);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    ownerToken = await user('owner');
    otherToken = await user('other');
    staffToken = await user('staff', 'ORDER_MANAGER');
    const p = await prisma.product.create({
      data: { sku: `CF-${run}`, price: 150, inventory: { create: { stock: 50 } }, translations: { create: [{ locale: 'en', name: 'Confirmation part' }] } },
    });
    productId = p.id;
    productIds.push(p.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { items: { some: { productId: { in: productIds } } } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.cart.deleteMany({ where: { OR: [{ sessionId: { in: sessionIds } }, { userId: { in: ids } }] } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  describe('a guest', () => {
    it('gets a token from checkout and can read the summary with it', async () => {
      const order = await guestOrder();
      expect(order.confirmationToken).toBe(confirmationToken(order.id));
      const res = await confirmation(order.id).set('x-order-token', order.confirmationToken);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: order.id, status: 'PENDING_PAYMENT', paymentMethod: 'CASH', fulfillmentMethod: 'DELIVERY', deliveryAddress: '1 Test Street' });
      expect(Number(res.body.total)).toBe(300);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0]).toMatchObject({ sku: `CF-${run}`, quantity: 2 });
      expect(res.body.items[0].translations).toEqual([{ locale: 'en', name: 'Confirmation part' }]);
    });

    it('is refused without the token, with a wrong one, or with the token of another order', async () => {
      const a = await guestOrder();
      const b = await guestOrder();
      expect((await confirmation(a.id)).status).toBe(404);
      expect((await confirmation(a.id).set('x-order-token', 'nope')).status).toBe(404);
      expect((await confirmation(a.id).set('x-order-token', '')).status).toBe(404);
      expect((await confirmation(a.id).set('x-order-token', b.confirmationToken)).status).toBe(404);
      expect((await confirmation(a.id).set('x-order-token', `${a.confirmationToken}x`)).status).toBe(404);
    });

    it('still works when a stale sign-in token is also sent', async () => {
      const order = await guestOrder();
      const res = await confirmation(order.id).set('Authorization', 'Bearer not.a.token').set('x-order-token', order.confirmationToken);
      expect(res.status).toBe(200);
    });

    it('sees the same token again when the checkout is replayed with its idempotency key', async () => {
      const sessionId = await mint();
      sessionIds.push(sessionId);
      await http().post('/cart/items').set('x-session-id', sessionId).send({ productId, quantity: 1 });
      const idempotencyKey = randomUUID();
      const first = await placeCheckout(app.getHttpServer(), { 'x-session-id': sessionId }, { ...body, idempotencyKey });
      const again = await placeCheckout(app.getHttpServer(), { 'x-session-id': sessionId }, { ...body, idempotencyKey });
      expect(again.body.id).toBe(first.body.id);
      expect(again.body.confirmationToken).toBe(first.body.confirmationToken);
    });
  });

  describe('a signed-in buyer', () => {
    it('reads their own order without a token, and nobody else can', async () => {
      const order = await userOrder(ownerToken);
      expect((await confirmation(order.id).set(authed(ownerToken))).status).toBe(200);
      expect((await confirmation(order.id).set(authed(otherToken))).status).toBe(404);
      expect((await confirmation(order.id)).status).toBe(404);
    });

    it('can open a guest order only with its token', async () => {
      const order = await guestOrder();
      expect((await confirmation(order.id).set(authed(ownerToken))).status).toBe(404);
      expect((await confirmation(order.id).set(authed(ownerToken)).set('x-order-token', order.confirmationToken)).status).toBe(200);
    });
  });

  it('lets staff read any confirmation', async () => {
    const order = await guestOrder();
    expect((await confirmation(order.id).set(authed(staffToken))).status).toBe(200);
  });

  it('answers 404 for an unknown order (same as a forbidden one) and 400 for a malformed id', async () => {
    const unknown = randomUUID();
    expect((await confirmation(unknown).set('x-order-token', confirmationToken(unknown))).status).toBe(404);
    expect((await confirmation('not-a-uuid')).status).toBe(400);
  });

  it('returns a summary only: no payment records, notes, phone numbers, customer profile or token', async () => {
    const order = await guestOrder();
    const res = await confirmation(order.id).set('x-order-token', order.confirmationToken);
    expect(Object.keys(res.body).sort()).toEqual(
      ['createdAt', 'deliveryAddress', 'fulfillmentMethod', 'id', 'items', 'orderNumber', 'paymentMethod', 'paymentStatus', 'shippingFee', 'shippingPending', 'status', 'subtotal', 'tax', 'total'].sort(),
    );
    const text = JSON.stringify(res.body);
    for (const secret of ['internal-note', '01012345678', 'Guest Buyer', order.confirmationToken, 'providerRef', 'idempotencyKey']) {
      expect([secret, text.includes(secret)]).toEqual([secret, false]);
    }
  });

  it('keeps the staff-only order endpoint closed to buyers', async () => {
    const order = await guestOrder();
    expect((await http().get(`/orders/${order.id}`).set('x-order-token', order.confirmationToken)).status).toBe(401);
    expect((await http().get(`/orders/${order.id}`).set(authed(ownerToken))).status).toBe(403);
  });
});
