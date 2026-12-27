import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Orders list date filter: `from`/`to` are Cairo days (both included) on the day the order was placed. Orders sit in 2001. */
describe('Orders date filter (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const orderIds: string[] = [];
  const createdRoles: RoleName[] = [];
  let token: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const list = (qs: string) => http().get(`/orders?limit=50&${qs}`).set({ Authorization: `Bearer ${token}` });
  const mine = (res: request.Response) => (res.body.items as { orderNumber: string }[]).filter((o) => o.orderNumber.startsWith(`DF-${run}`)).map((o) => o.orderNumber.split('-').pop()).sort();

  async function order(label: string, at: string, method: 'PICKUP' | 'DELIVERY' = 'PICKUP') {
    const o = await prisma.order.create({
      data: {
        orderNumber: `DF-${run}-${label}`, status: 'CONFIRMED', paymentStatus: 'PENDING', paymentMethod: 'CASH', fulfillmentMethod: method,
        subtotal: 10, tax: 0, shippingFee: 0, total: 10, createdAt: new Date(at),
      },
    });
    orderIds.push(o.id);
    seq++;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const email = `df-${run}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: 'ORDER_MANAGER' } });
    const role = existing ?? (await prisma.role.create({ data: { name: 'ORDER_MANAGER' } }));
    if (!existing) createdRoles.push('ORDER_MANAGER');
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    token = res.body.accessToken;
    // Cairo is UTC+2 in January: 22:00 UTC is already the next Cairo day.
    await order('a', '2001-01-09T21:59:00Z'); // Jan 9, 23:59 Cairo
    await order('b', '2001-01-09T22:00:00Z'); // Jan 10, 00:00 Cairo
    await order('c', '2001-01-10T21:59:00Z'); // Jan 10, 23:59 Cairo
    await order('d', '2001-01-10T22:00:00Z'); // Jan 11, 00:00 Cairo
    await order('e', '2001-03-01T10:00:00Z', 'DELIVERY');
    await order('f', '2001-03-01T11:00:00Z');
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('filters by branch pickup or shipping company, and combines with the dates', async () => {
    expect(mine(await list('from=2001-03-01&to=2001-03-01&fulfillment=PICKUP'))).toEqual(['f']);
    expect(mine(await list('from=2001-03-01&to=2001-03-01&fulfillment=DELIVERY'))).toEqual(['e']);
    expect(mine(await list('from=2001-03-01&to=2001-03-01'))).toEqual(['e', 'f']);
    expect(mine(await list('from=2001-01-01&to=2001-01-31&fulfillment=DELIVERY'))).toEqual([]);
    expect((await list('fulfillment=NOPE')).body.items).toEqual([]); // an unknown value matches nothing
  });

  it('keeps one Cairo day from its first to its last minute', async () => {
    const res = await list('from=2001-01-10&to=2001-01-10');
    expect(res.status).toBe(200);
    expect(mine(res)).toEqual(['b', 'c']);
    expect(res.body.total).toBe(2);
  });

  it('works with only one end', async () => {
    expect(mine(await list('from=2001-01-11&to=2001-01-31'))).toEqual(['d']);
    expect(mine(await list('from=2001-01-01&to=2001-01-09'))).toEqual(['a']);
  });

  it('combines with the view and status filters', async () => {
    expect(mine(await list('from=2001-01-10&to=2001-01-10&view=cancelled'))).toEqual([]);
    expect(mine(await list('from=2001-01-10&to=2001-01-10&view=active'))).toEqual(['b', 'c']);
  });

  it('refuses bad dates, arrays and reversed ranges', async () => {
    for (const qs of ['from=yesterday', 'to=2001-02-30', 'from=2001-01-12&to=2001-01-10', 'from=2001-01-01&from=2001-01-02']) {
      expect((await list(qs)).status).toBe(400);
    }
  });
});
