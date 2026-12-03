import { randomInt, randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Staff customer search and history. A customer is a phone number; nothing is merged by name and nothing is written. */
describe('Customers admin (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const profileIds: string[] = [];
  const orderIds: string[] = [];
  const bookingIds: string[] = [];
  const productIds: string[] = [];
  let adminToken: string;
  let orderToken: string;
  let serviceToken: string;
  let inventoryToken: string;
  let customerToken: string;
  let product: string;
  let seq = 0;

  const suffix = () => String(randomInt(10_000_000, 99_999_999));
  const A = suffix(); // the customer under test
  const B = suffix(); // another person with the very same name
  const local = (s: string) => `010${s}`;
  const intl = (s: string) => `+20 10 ${s.slice(0, 4)} ${s.slice(4)}`;
  const keyOf = (s: string) => `10${s}`;
  const NAME = `زبون${run}`;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const search = (q: string, token = adminToken) => http().get('/customers/search').query({ q }).set(authed(token));
  const history = (key: string, token = adminToken) => http().get('/customers/history').query({ key }).set(authed(token));

  async function user(label: string, roleName?: RoleName) {
    const email = `cu-${run}-${label}@example.test`;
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

  const order = async (data: { customerId?: string; guestName?: string; guestPhone?: string; total: number; at: string; status?: 'SHIPPED' | 'CANCELLED' | 'PENDING_PAYMENT'; payment?: 'PAID' | 'PENDING' | 'CANCELLED' }) => {
    const o = await prisma.order.create({
      data: {
        orderNumber: `CU-${run}-${seq++}`, customerId: data.customerId, guestName: data.guestName, guestPhone: data.guestPhone,
        status: data.status ?? 'SHIPPED', paymentStatus: data.payment ?? 'PAID', paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP',
        subtotal: data.total, total: data.total, createdAt: new Date(data.at),
        items: { create: [{ productId: product, quantity: 1, unitPrice: data.total, subtotal: data.total }] },
      },
    });
    orderIds.push(o.id);
    return o.id;
  };

  const booking = async (data: { customerId?: string; fullName: string; phone: string; date: string; status: 'COMPLETED' | 'CONFIRMED' | 'CANCELLED' }) => {
    const b = await prisma.serviceBooking.create({
      data: { bookingRef: `CU-${run}-${seq++}`, customerId: data.customerId, fullName: data.fullName, phone: data.phone, licenseNumber: `CU${run}`, date: new Date(data.date), startTime: '10:00', endTime: '11:00', status: data.status },
    });
    bookingIds.push(b.id);
    return b.id;
  };

  let guestOrderId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    adminToken = await user('admin', 'ADMIN');
    orderToken = await user('order', 'ORDER_MANAGER');
    serviceToken = await user('service', 'SERVICE_MANAGER');
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
    customerToken = await user('customer');
    product = (await prisma.product.create({ data: { sku: `CU-${run}`, price: 100, inventory: { create: { stock: 5 } } } })).id;
    productIds.push(product);

    // Customer A: an account (phone written the local way) ...
    const profile = await prisma.customerProfile.create({ data: { fullName: `${NAME} أحمد`, phone: local(A), address: 'شارع التحرير' } });
    profileIds.push(profile.id);
    await order({ customerId: profile.id, total: 300, at: '2026-11-01T10:00:00Z' });
    await order({ customerId: profile.id, total: 999, at: '2026-11-02T10:00:00Z', status: 'CANCELLED', payment: 'CANCELLED' });
    await booking({ customerId: profile.id, fullName: `${NAME} أحمد`, phone: local(A), date: '2026-11-10', status: 'COMPLETED' });
    // ... and the same number used as a guest, written another way
    guestOrderId = await order({ guestName: 'ضيف', guestPhone: intl(A), total: 200, at: '2026-11-20T10:00:00Z' });
    await booking({ fullName: 'ضيف', phone: intl(A), date: '2026-12-05', status: 'CONFIRMED' });
    // Customer B: the same name, another number. Must never be merged with A.
    await order({ guestName: `${NAME} أحمد`, guestPhone: local(B), total: 50, at: '2026-11-25T10:00:00Z' });
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { id: { in: bookingIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.customerProfile.deleteMany({ where: { id: { in: profileIds } } });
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

  describe('search', () => {
    it('finds by part of a name, and lists two people with the same name separately', async () => {
      const res = await search(NAME);
      expect(res.status).toBe(200);
      expect(res.body.map((c: { key: string }) => c.key).sort()).toEqual([keyOf(A), keyOf(B)].sort());
    });

    it('treats Arabic spelling variants as the same letters', async () => {
      const res = await search(`${NAME} احمد`);
      expect(res.body).toHaveLength(2);
    });

    it('finds by phone in any written form and returns one row for one number', async () => {
      for (const q of [local(A), intl(A), `+2010${A}`, A.slice(2, 8)]) {
        const res = await search(q);
        expect(res.status).toBe(200);
        const mine = res.body.filter((c: { key: string }) => c.key === keyOf(A));
        expect([q, mine.length]).toEqual([q, 1]);
      }
      const row = (await search(local(A))).body[0];
      expect(row).toMatchObject({ key: keyOf(A), name: `${NAME} أحمد`, hasAccount: true });
    });

    it('answers an empty list for no match and 400 for a too-short or missing search', async () => {
      expect((await search('zzzz-no-such-customer-' + run)).body).toEqual([]);
      expect((await search('a')).status).toBe(400);
      expect((await http().get('/customers/search').set(authed(adminToken))).status).toBe(400);
    });

    it('does not treat % or _ in the search as wildcards', async () => {
      expect((await search('%%')).body).toEqual([]);
      expect((await search('__')).body).toEqual([]);
    });
  });

  describe('history', () => {
    it('builds the profile and one timeline, newest first, from account and phone-only records', async () => {
      const res = await history(keyOf(A));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ key: keyOf(A), name: `${NAME} أحمد`, phone: local(A), address: 'شارع التحرير', hasAccount: true });
      expect(res.body.stats).toMatchObject({ orders: 3, paidOrders: 2, totalSpent: '500', completedBookings: 1, bookings: 2 });
      const tl = res.body.timeline as { type: string; at: string; via: string }[];
      expect(tl).toHaveLength(5);
      expect(tl.map((e) => e.at)).toEqual([...tl.map((e) => e.at)].sort().reverse());
      expect(tl[0]).toMatchObject({ type: 'booking', via: 'phone', startTime: '10:00', date: '2026-12-05' });
      expect(res.body.viaPhone).toBe(2);
      expect(new Date(res.body.stats.lastInteraction).getTime()).toBeGreaterThan(0);
    });

    it('counts spent money only from paid orders', async () => {
      const res = await history(keyOf(A));
      const cancelled = res.body.timeline.find((e: { total?: string }) => e.total === '999');
      expect(cancelled.status).toBe('CANCELLED');
      expect(res.body.stats.totalSpent).toBe('500');
    });

    it('never merges a person with the same name but another phone', async () => {
      const a = await history(keyOf(A));
      const b = await history(keyOf(B));
      expect(a.body.timeline.some((e: { orderNumber?: string }) => e.orderNumber && b.body.timeline.some((x: { orderNumber?: string }) => x.orderNumber === e.orderNumber))).toBe(false);
      expect(b.body).toMatchObject({ hasAccount: false, name: `${NAME} أحمد` });
      expect(b.body.stats).toMatchObject({ orders: 1, totalSpent: '50', completedBookings: 0 });
    });

    it('does not change any record', async () => {
      await history(keyOf(A));
      expect((await prisma.order.findUniqueOrThrow({ where: { id: guestOrderId } })).customerId).toBeNull();
    });

    it('shows a profile with no phone by its own key, and a single unlinked record by its record key', async () => {
      const lone = await prisma.customerProfile.create({ data: { fullName: `${NAME} بدون هاتف`, phone: '' } });
      profileIds.push(lone.id);
      const found = (await search(`${NAME} بدون`)).body;
      expect(found).toHaveLength(1);
      expect(found[0].key).toBe(`p:${lone.id}`);
      expect((await history(`p:${lone.id}`)).body).toMatchObject({ hasAccount: true, timeline: [] });
      const oid = await order({ guestName: `${NAME} بلا رقم`, guestPhone: '12', total: 10, at: '2026-11-26T10:00:00Z' });
      expect((await history(`order:${oid}`)).body.timeline).toHaveLength(1);
    });

    it('answers 404 for an unknown customer and 400 for a malformed key', async () => {
      expect((await history('1999999999')).status).toBe(404);
      for (const key of ['abc', '123', 'p:nope', "1012345678' OR 1=1", 'order:']) expect([key, (await history(key)).status]).toEqual([key, 400]);
    });
  });

  describe('who sees what', () => {
    it('hides money and orders from service staff, and bookings from order staff', async () => {
      const service = (await history(keyOf(A), serviceToken)).body;
      expect(service.stats).toMatchObject({ orders: null, paidOrders: null, totalSpent: null, completedBookings: 1 });
      expect(service.timeline.every((e: { type: string }) => e.type === 'booking')).toBe(true);
      const orders = (await history(keyOf(A), orderToken)).body;
      expect(orders.stats).toMatchObject({ orders: 3, totalSpent: '500', completedBookings: null, bookings: null });
      expect(orders.timeline.every((e: { type: string }) => e.type === 'order')).toBe(true);
    });

    it('is closed to the public, customers and other staff roles', async () => {
      expect((await http().get('/customers/search?q=abc')).status).toBe(401);
      expect((await http().get(`/customers/history?key=${keyOf(A)}`)).status).toBe(401);
      expect((await search('abc', customerToken)).status).toBe(403);
      expect((await history(keyOf(A), customerToken)).status).toBe(403);
      expect((await search('abc', inventoryToken)).status).toBe(403);
    });
  });

  describe('list (everybody by default, searchable, paged)', () => {
    const list = (query: Record<string, string | number>, token = adminToken) => http().get('/customers').query(query).set(authed(token));

    it('lists every customer without a search, newest activity first, with a total', async () => {
      const res = await list({ limit: 50 });
      expect(res.status).toBe(200);
      expect(res.body.page).toBe(1);
      expect(res.body.total).toBeGreaterThanOrEqual(1);
      expect(res.body.items.length).toBeGreaterThanOrEqual(1);
      expect(res.body.items.length).toBeLessThanOrEqual(50);
      const times = res.body.items.map((c: { lastAt: string }) => new Date(c.lastAt).getTime());
      expect([...times].sort((a, b) => b - a)).toEqual(times);
      expect(res.body.items[0]).toEqual(expect.objectContaining({ key: expect.any(String), name: expect.any(String), phone: expect.any(String), hasAccount: expect.any(Boolean) }));
    });

    it('pages without repeating or dropping anyone', async () => {
      const all = (await list({ limit: 50 })).body;
      const size = 2;
      const pages = Math.ceil(Math.min(all.total, 50) / size);
      const seen: string[] = [];
      for (let p = 1; p <= pages; p++) {
        const res = await list({ limit: size, page: p });
        expect(res.body.total).toBe(all.total);
        seen.push(...res.body.items.map((c: { key: string }) => c.key));
      }
      expect(new Set(seen).size).toBe(seen.length);
      expect(seen.slice(0, 50)).toEqual(all.items.map((c: { key: string }) => c.key).slice(0, seen.length));
      const beyond = await list({ limit: 2, page: 100000 });
      expect(beyond.body.items).toEqual([]);
    });

    it('narrows by a phone written any way, or by a name', async () => {
      for (const q of [local(A), intl(A), A.slice(2)]) {
        const res = await list({ q });
        expect(res.status).toBe(200);
        expect(res.body.items.some((c: { key: string }) => c.key === keyOf(A))).toBe(true);
        expect(res.body.total).toBe(res.body.items.length);
      }
      const byName = await list({ q: NAME });
      expect(byName.body.items.length).toBeGreaterThanOrEqual(1);
      expect(byName.body.items.every((c: { name: string }) => c.name.includes(NAME))).toBe(true);
    });

    it('answers an empty page for a text that cannot be searched, and for no match', async () => {
      expect((await list({ q: 'a' })).body).toMatchObject({ items: [], total: 0 });
      expect((await list({ q: `nobody-${randomUUID()}` })).body).toMatchObject({ items: [], total: 0 });
    });

    it('rejects a bad page or limit, and is closed to the public, customers and other staff', async () => {
      expect((await list({ limit: 51 })).status).toBe(400);
      expect((await list({ limit: 0 })).status).toBe(400);
      expect((await list({ page: 0 })).status).toBe(400);
      expect((await list({ page: 'x' })).status).toBe(400);
      expect((await http().get('/customers')).status).toBe(401);
      expect((await list({}, customerToken)).status).toBe(403);
      expect((await list({}, inventoryToken)).status).toBe(403);
    });
  });
});
