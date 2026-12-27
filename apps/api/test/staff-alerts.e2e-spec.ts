import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { placeCheckout } from './checkout-helper';

/** New orders, bookings, requests, listings and low stock alert the staff; the alerts carry no contact details. */
describe('Staff alerts (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  const dates: string[] = [];
  const PHONE = '01098765432';
  let staffToken: string;
  let customerToken: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function user(label: string, roleName?: RoleName) {
    const email = `alert-${run}-${label}@example.test`;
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

  /** Alerts (staff broadcasts) of a type that mention `text`. */
  const alertsWith = (type: string, text: string) =>
    prisma.notification.findMany({ where: { type: type as never, userId: null, OR: [{ body: { contains: text } }, { title: { contains: text } }] } });

  async function product(stock: number, inv: { lowStockThreshold?: number; lowStockIgnored?: boolean } = {}) {
    const p = await prisma.product.create({ data: { sku: `AL-${run}-${seq++}`, price: 100, inventory: { create: { stock, ...inv } } } });
    productIds.push(p.id);
    return p;
  }

  async function checkout(productId: string, quantity: number) {
    const sid = (await http().post('/cart/session')).body.sessionId as string;
    sessionIds.push(sid);
    await http().post('/cart/items').set('x-session-id', sid).send({ productId, quantity });
    const res = await placeCheckout(app.getHttpServer(), { 'x-session-id': sid }, { guestName: 'Alert Buyer', guestPhone: PHONE, fulfillmentMethod: 'DELIVERY', deliveryAddress: '12 Test Street, Cairo' });
    expect(res.status).toBe(201);
    return res.body as { id: string; orderNumber: string };
  }
  const pay = (orderId: string) => http().patch(`/orders/${orderId}/status`).set(authed(staffToken)).send({ status: 'SHIPPED' });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staffToken = await user('staff', 'ORDER_MANAGER');
    customerToken = await user('customer');
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { OR: [{ body: { contains: run } }, { body: { contains: 'AL-' + run } }, { title: { contains: run } }, { body: { contains: 'Alert Biz' } }, { body: { contains: 'Alert part' } }, { body: { contains: 'Alert Booker' } }] } });
    const where = { date: { in: dates.map((d) => new Date(d)) } };
    await prisma.serviceBooking.deleteMany({ where });
    await prisma.bookingSlot.deleteMany({ where });
    await prisma.order.deleteMany({ where: { items: { some: { productId: { in: productIds } } } } });
    await prisma.wholesaleRequest.deleteMany({ where: { businessName: { startsWith: 'Alert Biz' } } });
    await prisma.wholesaleRequest.deleteMany({ where: { businessName: 'Alert Parts Buyer' } });
    await prisma.carListing.deleteMany({ where: { description: `alert-${run}` } });
    await prisma.vehicleModel.deleteMany({ where: { slug: `al-${run}` } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.cart.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('a new order alerts the staff, shows in their list and unread count, and keeps contact details out', async () => {
    const p = await product(50);
    const unread = async (token: string) => Number((await http().get('/notifications/unread-count').set(authed(token))).text);
    const before = await unread(staffToken);
    const order = await checkout(p.id, 1);

    const found = await alertsWith('ORDER_CREATED', order.orderNumber);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ userId: null, isRead: false, data: { orderId: order.id } });
    expect(JSON.stringify(found[0])).not.toContain(PHONE);
    expect(JSON.stringify(found[0])).not.toContain('Alert Buyer');

    expect(await unread(staffToken)).toBe(before + 1);
    const list = (await http().get('/notifications').set(authed(staffToken))).body as { id: string }[];
    expect(list.some((n) => n.id === found[0].id)).toBe(true);
  });

  it('customers never see staff alerts', async () => {
    const p = await product(50);
    const order = await checkout(p.id, 1);
    const alert = (await alertsWith('ORDER_CREATED', order.orderNumber))[0];
    expect((await http().get('/notifications').set(authed(customerToken))).body.some((n: { id: string }) => n.id === alert.id)).toBe(false);
    expect(Number((await http().get('/notifications/unread-count').set(authed(customerToken))).text)).toBe(0);
    expect((await http().patch(`/notifications/${alert.id}/read`).set(authed(customerToken))).status).toBe(404);
  });

  it('a wholesale request, a parts request, a car listing and a booking each alert the staff', async () => {
    const wholesale = await http().post('/wholesale/requests').send({ businessName: `Alert Biz ${run}`, contactPerson: 'Contact', phone: PHONE, city: 'Cairo', address: '12 Test St, Cairo', items: [{ productName: 'Pads', quantity: 4 }] });
    expect(wholesale.status).toBe(201);
    const w = await alertsWith('WHOLESALE_REQUEST', `Alert Biz ${run}`);
    expect(w).toHaveLength(1);
    expect(w[0].data).toMatchObject({ kind: 'wholesale', requestId: wholesale.body.id });

    const parts = await http().post('/wholesale/parts-requests').send({ fullName: 'Alert Parts Buyer', phone: PHONE, partName: `Alert part ${run}` });
    expect(parts.status).toBe(201);
    const pr = await alertsWith('WHOLESALE_REQUEST', `Alert part ${run}`);
    expect(pr).toHaveLength(1);
    expect(pr[0].data).toMatchObject({ kind: 'parts', requestId: parts.body.id });
    expect(JSON.stringify(pr[0])).not.toContain(PHONE);

    const model = await prisma.vehicleModel.create({ data: { slug: `al-${run}`, name: `Alert ${run}` } });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    let form = http().post('/marketplace/listings');
    for (const [k, v] of Object.entries({ modelId: model.id, year: '2019', price: '123456', mileage: '1000', transmission: 'Manual', fuelType: 'Petrol', condition: 'Factory', color: 'red', sellerPhone: '01012345678', sellerName: 'Test Seller', trafficUnit: 'Nasr City traffic unit', trimLevel: 'TOP', inspectionAddress: 'Nasr City, street 9', description: `alert-${run}` })) form = form.field(k, v);
    for (let i = 0; i < 5; i++) form = form.attach('photos', png, { filename: `p${i}.png`, contentType: 'image/png' });
    const listing = await form;
    expect(listing.status).toBe(201);
    const l = await prisma.notification.findMany({ where: { type: 'CAR_LISTING_SUBMITTED', userId: null, body: { contains: '123456' } } });
    expect(l.some((n) => (n.data as { listingId?: string } | null)?.listingId === listing.body.id)).toBe(true);

    const date = new Date(Date.UTC(2100, 0, 6 + 7 * (Math.floor(Math.random() * 3000) + 400))).toISOString().slice(0, 10);
    dates.push(date);
    const booking = await http().post('/bookings').send({ fullName: 'Alert Booker', phone: PHONE, licenseNumber: 'ALT123', serviceTypeIds: [], date, startTime: '10:00' });
    expect(booking.status).toBe(201);
    expect(await alertsWith('BOOKING_CREATED', `${date} 10:00`)).toHaveLength(1);
  });

  it('reports low stock once, when a sale takes a part down to its threshold', async () => {
    const p = await product(7, { lowStockThreshold: 5 });
    const alerts = () => alertsWith('LOW_STOCK', p.sku);

    const a = await checkout(p.id, 1);
    expect((await pay(a.id)).status).toBe(200); // 7 -> 6, still above 5
    expect(await alerts()).toHaveLength(0);

    const b = await checkout(p.id, 2);
    expect((await pay(b.id)).status).toBe(200); // 6 -> 4, crosses
    const crossed = await alerts();
    expect(crossed).toHaveLength(1);
    expect(crossed[0].body).toContain(`${p.sku}: 4 left`);

    const c = await checkout(p.id, 1);
    expect((await pay(c.id)).status).toBe(200); // 4 -> 3, already low: no second alert
    expect(await alerts()).toHaveLength(1);
  });

  it('the default threshold of a new part is 2', async () => {
    const p = await product(4);
    const alerts = () => alertsWith('LOW_STOCK', p.sku);
    expect((await pay((await checkout(p.id, 1)).id)).status).toBe(200); // 4 -> 3
    expect(await alerts()).toHaveLength(0);
    expect((await pay((await checkout(p.id, 1)).id)).status).toBe(200); // 3 -> 2, crosses
    expect(await alerts()).toHaveLength(1);
  });

  it('a part whose low-stock warning is ignored is reported only when it runs out', async () => {
    const p = await product(3, { lowStockThreshold: 2, lowStockIgnored: true });
    const alerts = () => alertsWith('LOW_STOCK', p.sku);
    expect((await pay((await checkout(p.id, 1)).id)).status).toBe(200); // 3 -> 2: would cross, but ignored
    expect(await alerts()).toHaveLength(0);
    expect((await pay((await checkout(p.id, 2)).id)).status).toBe(200); // 2 -> 0
    const out = await alerts();
    expect(out).toHaveLength(1);
    expect(out[0].body).toContain(`${p.sku}: 0 left`);
  });

  it('an order that is only placed (not paid) does not raise a low-stock alert', async () => {
    const p = await product(6);
    await checkout(p.id, 3);
    expect(await alertsWith('LOW_STOCK', p.sku)).toHaveLength(0);
  });
});
