import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { checkoutBody } from './checkout-helper';

/** "Confirm on WhatsApp": staff opening the message leaves one mark on the booking or order, visible to staff only. */
describe('Confirmed on WhatsApp (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const PHONE = '01055555555';
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  const dates: string[] = [];
  let serviceToken: string;
  let orderToken: string;
  let customer: string;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  async function user(label: string, roleName?: RoleName) {
    const email = `wac-${run}-${label}@example.test`;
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

  const newBooking = async () => {
    const date = new Date(Date.UTC(2100, 0, 6 + 7 * (Math.floor(Math.random() * 3000) + 400))).toISOString().slice(0, 10);
    dates.push(date);
    const res = await http().post('/bookings').send({ fullName: 'Wa Booker', phone: PHONE, licenseNumber: 'WAC123', serviceTypeIds: [], date, startTime: '10:00' });
    expect(res.status).toBe(201);
    return { id: res.body.id as string, ref: res.body.bookingRef as string };
  };
  const newOrder = async () => {
    const p = await prisma.product.create({ data: { sku: `WA-${run}-${productIds.length}`, price: 100, inventory: { create: { stock: 5 } } } });
    productIds.push(p.id);
    const sid = (await http().post('/cart/session')).body.sessionId as string;
    sessionIds.push(sid);
    await http().post('/cart/items').set('x-session-id', sid).send({ productId: p.id, quantity: 1 });
    const res = await http().post('/orders/checkout').set('x-session-id', sid).send(await checkoutBody(app.getHttpServer(), { 'x-session-id': sid }, { guestPhone: PHONE }));
    expect(res.status).toBe(201);
    return { id: res.body.id as string, number: res.body.orderNumber as string };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    serviceToken = await user('service', 'SERVICE_MANAGER');
    orderToken = await user('order', 'ORDER_MANAGER');
    customer = await user('customer');
  });

  afterAll(async () => {
    const orders = await prisma.order.findMany({ where: { items: { some: { productId: { in: productIds } } } }, select: { id: true } });
    const orderIds = orders.map((o) => o.id);
    await prisma.paymentTransaction.deleteMany({ where: { payment: { orderId: { in: orderIds } } } });
    await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.cartItem.deleteMany({ where: { productId: { in: productIds } } });
    await prisma.cart.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.inventoryMovement.deleteMany({ where: { inventory: { productId: { in: productIds } } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.serviceBooking.deleteMany({ where: { date: { in: dates.map((d) => new Date(d)) }, phone: PHONE } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  describe('bookings', () => {
    it('marks the booking once, keeps the first mark on a repeat, and shows it in the list and the details', async () => {
      const b = await newBooking();
      expect((await http().get(`/bookings/${b.id}`).set(authed(serviceToken))).body.whatsappConfirmedAt).toBeNull();
      const first = await http().post(`/bookings/${b.id}/whatsapp-confirmed`).set(authed(serviceToken));
      expect(first.status).toBe(201);
      expect(first.body.first).toBe(true);
      const again = await http().post(`/bookings/${b.id}/whatsapp-confirmed`).set(authed(serviceToken));
      expect(again.status).toBe(201);
      expect(again.body.first).toBe(false);
      const lines = await prisma.bookingStatusHistory.count({ where: { bookingId: b.id, note: 'Confirmed on WhatsApp' } });
      expect(lines).toBe(1);
      const detail = (await http().get(`/bookings/${b.id}`).set(authed(serviceToken))).body;
      expect(detail.whatsappConfirmedAt).not.toBeNull();
      expect(typeof detail.whatsappConfirmedBy).toBe('string');
      const list = (await http().get('/bookings?scope=all&limit=100').set(authed(serviceToken))).body.items as { id: string; whatsappConfirmedAt: string | null }[];
      expect(list.find((x) => x.id === b.id)?.whatsappConfirmedAt).not.toBeNull();
    });

    it('simultaneous clicks leave one mark', async () => {
      const b = await newBooking();
      await Promise.all([1, 2, 3, 4].map(() => http().post(`/bookings/${b.id}/whatsapp-confirmed`).set(authed(serviceToken))));
      expect(await prisma.bookingStatusHistory.count({ where: { bookingId: b.id, note: 'Confirmed on WhatsApp' } })).toBe(1);
    });

    it('is hidden from the public tracking page, refuses a cancelled booking, an unknown id and other roles', async () => {
      const b = await newBooking();
      await http().post(`/bookings/${b.id}/whatsapp-confirmed`).set(authed(serviceToken));
      const track = await http().post('/bookings/track').send({ bookingRef: b.ref, phone: PHONE });
      expect(track.status).toBe(201);
      expect(JSON.stringify(track.body)).not.toContain('WhatsApp');
      expect(track.body.history).toHaveLength(1);
      expect((await http().post(`/bookings/${b.id}/whatsapp-confirmed`).set(authed(orderToken))).status).toBe(403);
      expect((await http().post(`/bookings/${b.id}/whatsapp-confirmed`).set(authed(customer))).status).toBe(403);
      expect((await http().post(`/bookings/${b.id}/whatsapp-confirmed`)).status).toBe(401);
      expect((await http().post(`/bookings/${randomUUID()}/whatsapp-confirmed`).set(authed(serviceToken))).status).toBe(404);
      const c = await newBooking();
      await http().patch(`/bookings/${c.id}/status`).set(authed(serviceToken)).send({ status: 'CANCELLED' });
      expect((await http().post(`/bookings/${c.id}/whatsapp-confirmed`).set(authed(serviceToken))).status).toBe(409);
    });
  });

  describe('orders', () => {
    it('marks the order once and shows it to staff in the list and the details', async () => {
      const o = await newOrder();
      expect((await http().get(`/orders/${o.id}`).set(authed(orderToken))).body.whatsappConfirmedAt).toBeNull();
      expect((await http().post(`/orders/${o.id}/whatsapp-confirmed`).set(authed(orderToken))).body.first).toBe(true);
      expect((await http().post(`/orders/${o.id}/whatsapp-confirmed`).set(authed(orderToken))).body.first).toBe(false);
      expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, note: 'Confirmed on WhatsApp' } })).toBe(1);
      const detail = (await http().get(`/orders/${o.id}`).set(authed(orderToken))).body;
      expect(detail.whatsappConfirmedAt).not.toBeNull();
      const list = (await http().get('/orders?view=active&limit=100').set(authed(orderToken))).body.items as { id: string; whatsappConfirmedAt: string | null }[];
      expect(list.find((x) => x.id === o.id)?.whatsappConfirmedAt).not.toBeNull();
    });

    it('simultaneous clicks leave one mark', async () => {
      const o = await newOrder();
      await Promise.all([1, 2, 3, 4].map(() => http().post(`/orders/${o.id}/whatsapp-confirmed`).set(authed(orderToken))));
      expect(await prisma.orderStatusHistory.count({ where: { orderId: o.id, note: 'Confirmed on WhatsApp' } })).toBe(1);
    });

    it('is hidden from public tracking, refuses a shipped order, an unknown id and other roles', async () => {
      const o = await newOrder();
      await http().post(`/orders/${o.id}/whatsapp-confirmed`).set(authed(orderToken));
      const track = await http().post('/orders/track').send({ orderNumber: o.number, phone: PHONE });
      expect(track.status).toBe(201);
      expect(track.body.history.map((h: { status: string }) => h.status)).toEqual(['CONFIRMED']);
      expect((await http().post(`/orders/${o.id}/whatsapp-confirmed`).set(authed(serviceToken))).status).toBe(403);
      expect((await http().post(`/orders/${o.id}/whatsapp-confirmed`).set(authed(customer))).status).toBe(403);
      expect((await http().post(`/orders/${o.id}/whatsapp-confirmed`)).status).toBe(401);
      expect((await http().post(`/orders/${randomUUID()}/whatsapp-confirmed`).set(authed(orderToken))).status).toBe(404);
      const s = await newOrder();
      await http().patch(`/orders/${s.id}/status`).set(authed(orderToken)).send({ status: 'DELIVERED' });
      expect((await http().post(`/orders/${s.id}/whatsapp-confirmed`).set(authed(orderToken))).status).toBe(409);
    });

    it('filters the staff list by whether the confirmation was opened on WhatsApp', async () => {
      const done = await newOrder();
      const open = await newOrder();
      await http().post(`/orders/${done.id}/whatsapp-confirmed`).set(authed(orderToken));
      const ids = async (qs: string) => ((await http().get(`/orders?view=active&limit=100&${qs}`).set(authed(orderToken))).body.items as { id: string }[]).map((o) => o.id);
      const confirmed = await ids('whatsapp=confirmed');
      const pending = await ids('whatsapp=pending');
      expect(confirmed).toContain(done.id);
      expect(confirmed).not.toContain(open.id);
      expect(pending).toContain(open.id);
      expect(pending).not.toContain(done.id);
      expect(await ids('whatsapp=nope')).toEqual([]);
    });

    it('a customer\'s own list does not carry the mark', async () => {
      const mine = await http().get('/orders/me/list').set(authed(customer));
      expect(mine.status).toBe(200);
      for (const o of mine.body.items) expect(o).not.toHaveProperty('whatsappConfirmedAt');
    });
  });
});
