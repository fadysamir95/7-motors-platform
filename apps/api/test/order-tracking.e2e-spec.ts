import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { checkoutBody, placeCheckout } from './checkout-helper';

/** Order tracking for customers without an account: order number plus the phone used when ordering. */
describe('Order tracking (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  let productId: string;
  let staffToken: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const track = (orderNumber: string, phone: string) => http().post('/orders/track').send({ orderNumber, phone });
  // A phone number nobody else in the suite uses, so tests cannot match each other's orders.
  const phone = () => `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

  async function user(label: string, roleName?: RoleName) {
    const email = `trk-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    if (roleName) {
      const existing = await prisma.role.findUnique({ where: { name: roleName } });
      const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
      if (!existing) createdRoles.push(roleName);
      await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    }
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }

  async function guestOrder(guestPhone: string) {
    const sid = (await http().post('/cart/session')).body.sessionId as string;
    sessionIds.push(sid);
    await http().post('/cart/items').set('x-session-id', sid).send({ productId, quantity: 2 });
    const res = await http()
      .post('/orders/checkout')
      .set('x-session-id', sid)
      .send(await checkoutBody(app.getHttpServer(), { 'x-session-id': sid }, { fulfillmentMethod: 'DELIVERY', deliveryAddress: 'Secret Street 1', notes: 'internal-note-xyz', guestName: 'Track Buyer', guestPhone }));
    expect(res.status).toBe(201);
    return res.body as { id: string; orderNumber: string };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    productId = (await prisma.product.create({ data: { sku: `TR-${run}`, price: 50, inventory: { create: { stock: 200 } }, translations: { create: [{ locale: 'en', name: 'Tracked part' }] } } })).id;
    productIds.push(productId);
    staffToken = (await user('staff', 'ORDER_MANAGER')).token;
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { type: 'ORDER_CREATED', userId: null, createdAt: { gte: new Date(Date.now() - 3_600_000) }, body: { startsWith: 'ORD-' } } });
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

  it('finds an order by its number and phone, however the phone is typed', async () => {
    const p = phone();
    const order = await guestOrder(p);
    const international = `+20${p.slice(1)}`;
    const spaced = `${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6)}`;
    for (const typed of [p, international, spaced, `0020${p.slice(1)}`]) {
      const res = await track(order.orderNumber, typed);
      expect([typed, res.status]).toEqual([typed, 201]);
      expect(res.body.orderNumber).toBe(order.orderNumber);
    }
    expect((await track(` ${order.orderNumber.toLowerCase()} `, p)).status).toBe(201);
  });

  it('returns the status, items and the dates of each status change, and nothing private', async () => {
    const p = phone();
    const order = await guestOrder(p);
    await http().patch(`/orders/${order.id}/status`).set(authed(staffToken)).send({ status: 'PAID', note: 'staff-note-abc' });
    await http().patch(`/orders/${order.id}/status`).set(authed(staffToken)).send({ status: 'PROCESSING' });

    const res = await track(order.orderNumber, p);
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'fulfillmentMethod', 'history', 'items', 'orderNumber', 'paymentMethod', 'paymentStatus', 'shippingFee', 'shippingPending', 'status', 'total'].sort());
    expect(res.body).toMatchObject({ status: 'PROCESSING', paymentStatus: 'PAID', fulfillmentMethod: 'DELIVERY' });
    expect(Number(res.body.total)).toBe(100);
    expect(res.body.items).toEqual([{ sku: `TR-${run}`, translations: [{ locale: 'en', name: 'Tracked part' }], quantity: 2 }]);
    expect(res.body.history.map((h: { status: string }) => h.status)).toEqual(['PENDING_PAYMENT', 'PAID', 'PROCESSING']);
    expect(Object.keys(res.body.history[0]).sort()).toEqual(['createdAt', 'status']);

    const text = JSON.stringify(res.body);
    for (const secret of [p, 'Secret Street', 'internal-note-xyz', 'staff-note-abc', 'Track Buyer', 'providerRef', 'idempotencyKey', 'changedBy']) {
      expect([secret, text.includes(secret)]).toEqual([secret, false]);
    }
  });

  it('answers the same 404 for a wrong phone, another customer\'s phone and an unknown order', async () => {
    const pa = phone();
    const pb = phone();
    const a = await guestOrder(pa);
    await guestOrder(pb);
    const answers = [
      await track(a.orderNumber, phone()),
      await track(a.orderNumber, pb),
      await track(`ORD-${Date.now()}-999`, pa),
      await track(a.orderNumber, pa.slice(0, 10) + String((Number(pa[10]) + 1) % 10)), // the last digit is wrong
    ];
    for (const res of answers) expect(res.status).toBe(404);
    expect(new Set(answers.map((r) => JSON.stringify(r.body))).size).toBe(1);
  });

  it('refuses malformed input with 400', async () => {
    const p = phone();
    const order = await guestOrder(p);
    for (const body of [{}, { orderNumber: order.orderNumber }, { phone: p }, { orderNumber: 'x', phone: p }, { orderNumber: order.orderNumber, phone: '123' }, { orderNumber: order.orderNumber, phone: 'call me' }, { orderNumber: '"; drop table', phone: p }, { orderNumber: order.orderNumber, phone: p, extra: 1 }, { orderNumber: ['a'], phone: p }]) {
      const res = await http().post('/orders/track').send(body);
      expect([JSON.stringify(body), res.status]).toEqual([JSON.stringify(body), 400]);
    }
  });

  it('works for a signed-in customer\'s order through the phone given at checkout or saved on the profile', async () => {
    const buyer = await user('buyer');
    await http().post('/cart/items').set(authed(buyer.token)).send({ productId, quantity: 1 });
    const p = phone();
    const order = (await placeCheckout(app.getHttpServer(), authed(buyer.token), { guestPhone: p })).body as { orderNumber: string };
    expect((await track(order.orderNumber, p)).status).toBe(201);

    const q = phone();
    await http().post('/cart/items').set(authed(buyer.token)).send({ productId, quantity: 1 });
    const second = (await placeCheckout(app.getHttpServer(), authed(buyer.token))).body as { orderNumber: string };
    expect((await track(second.orderNumber, q)).status).toBe(404); // no phone on the order or the profile yet
    await prisma.customerProfile.update({ where: { userId: buyer.id }, data: { phone: q } });
    expect((await track(second.orderNumber, q)).status).toBe(201);
  });

  describe('rate limit', () => {
    beforeAll(() => { process.env.RATE_LIMIT = 'on'; });
    afterAll(() => { process.env.RATE_LIMIT = 'off'; });

    it('stops guessing after 10 tries from one address', async () => {
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) codes.push((await track(`ORD-0-${i}${seq++}`.padEnd(10, '0'), phone())).status);
      expect(codes.slice(0, 10).every((c) => c === 404)).toBe(true);
      expect(codes.slice(10)).toEqual([429, 429]);
    });
  });
});
