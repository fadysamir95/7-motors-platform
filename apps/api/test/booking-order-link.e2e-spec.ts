import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** A service booking may be linked to an order only by that order's owner (account) or the holder of its confirmation token. */
describe('Booking order link (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  const dates: string[] = [];
  let productId: string;
  let ownerToken: string;
  let otherToken: string;
  let week = 0;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });

  // A far-future Wednesday, a different one each call, so bookings never collide and the weekday is always the same.
  const newDate = () => {
    const d = new Date(Date.UTC(2100, 0, 6 + 7 * (Math.floor(Math.random() * 400) + week++ * 400)));
    const iso = d.toISOString().slice(0, 10);
    dates.push(iso);
    return iso;
  };
  const body = (extra: Record<string, unknown> = {}) => ({
    fullName: 'Link Test',
    phone: '01000000000',
    licenseNumber: 'LNK123',
    serviceTypeIds: [],
    date: newDate(),
    startTime: '10:00',
    ...extra,
  });

  async function register(label: string) {
    const email = `link-${run}-${label}@example.test`;
    emails.push(email);
    return (await http().post('/auth/register').send({ email, password: PASSWORD })).body.accessToken as string;
  }

  async function guestOrder() {
    const sid = (await http().post('/cart/session')).body.sessionId as string;
    sessionIds.push(sid);
    await http().post('/cart/items').set('x-session-id', sid).send({ productId, quantity: 1 });
    const res = await http().post('/orders/checkout').set('x-session-id', sid).send({ paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', guestName: 'G', guestPhone: '01000000000' });
    return res.body as { id: string; confirmationToken: string };
  }

  async function ownedOrder(token: string) {
    await http().post('/cart/items').set(authed(token)).send({ productId, quantity: 1 });
    return (await http().post('/orders/checkout').set(authed(token)).send({ paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP' })).body as { id: string };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    productId = (await prisma.product.create({ data: { sku: `LK-${run}`, price: 10, inventory: { create: { stock: 100 } } } })).id;
    productIds.push(productId);
    ownerToken = await register('owner');
    otherToken = await register('other');
  });

  afterAll(async () => {
    const where = { date: { in: dates.map((d) => new Date(d)) } };
    await prisma.serviceBooking.deleteMany({ where });
    await prisma.bookingSlot.deleteMany({ where });
    await prisma.order.deleteMany({ where: { items: { some: { productId: { in: productIds } } } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.cart.deleteMany({ where: { OR: [{ sessionId: { in: sessionIds } }, { userId: { in: ids } }] } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.notification.deleteMany({ where: { type: 'BOOKING_CREATED', body: { contains: 'Link Test' } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('links a guest booking when the order token is sent', async () => {
    const order = await guestOrder();
    const res = await http().post('/bookings').set('x-order-token', order.confirmationToken).send(body({ orderId: order.id }));
    expect(res.status).toBe(201);
    expect(res.body.orderId).toBe(order.id);
  });

  it('links a signed-in owner\'s booking without any token', async () => {
    const order = await ownedOrder(ownerToken);
    const res = await http().post('/bookings').set(authed(ownerToken)).send(body({ orderId: order.id }));
    expect(res.status).toBe(201);
    expect(res.body.orderId).toBe(order.id);
  });

  it('books without the link, and without an error, for anyone else', async () => {
    const guest = await guestOrder();
    const mine = await ownedOrder(ownerToken);
    const other = await guestOrder();
    const cases: [string, request.Test][] = [
      ['no token', http().post('/bookings').send(body({ orderId: guest.id }))],
      ['a wrong token', http().post('/bookings').set('x-order-token', 'nope').send(body({ orderId: guest.id }))],
      ['another order\'s token', http().post('/bookings').set('x-order-token', other.confirmationToken).send(body({ orderId: guest.id }))],
      ['another account', http().post('/bookings').set(authed(otherToken)).send(body({ orderId: mine.id }))],
      ['a guest on an account order', http().post('/bookings').send(body({ orderId: mine.id }))],
      ['an unknown order', http().post('/bookings').send(body({ orderId: randomUUID() }))],
    ];
    for (const [label, req] of cases) {
      const res = await req;
      expect([label, res.status]).toEqual([label, 201]);
      expect([label, res.body.orderId]).toEqual([label, null]);
    }
  });

  it('refuses malformed ids instead of failing with a server error', async () => {
    for (const extra of [{ orderId: 'not-a-uuid' }, { modelId: 'nope' }, { variantId: 'nope' }, { serviceTypeIds: ['nope'] }]) {
      const res = await http().post('/bookings').send(body(extra));
      expect([JSON.stringify(extra), res.status]).toEqual([JSON.stringify(extra), 400]);
    }
  });

  it('answers 400 (not 500) for well-formed ids that do not exist', async () => {
    for (const extra of [{ modelId: randomUUID() }, { serviceTypeIds: [randomUUID()] }]) {
      const res = await http().post('/bookings').send(body(extra));
      expect([JSON.stringify(extra), res.status]).toEqual([JSON.stringify(extra), 400]);
    }
  });
});
