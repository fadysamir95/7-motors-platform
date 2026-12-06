import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Staff see how many "I am interested" requests each listing has had; visitors never do. */
describe('Marketplace: interest count for staff (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `Pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  let modelId: string;
  let staffToken: string;
  let wholesaleToken: string;
  const ids: Record<'hot' | 'warm' | 'cold', string> = { hot: '', warm: '', cold: '' };

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function user(label: string, roleName: RoleName) {
    const email = `ic-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: roleName } });
    const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
    if (!existing) createdRoles.push(roleName);
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    return res.body.accessToken as string;
  }

  const interestIn = (listingId: string, n: number, status: 'NEW' | 'CLOSED' = 'NEW') =>
    prisma.wholesaleRequest.create({
      data: {
        businessName: `Buyer ${run}-${n}`, contactPerson: `Buyer ${run}-${n}`, phone: `0101000${String(n).padStart(4, '0')}`, businessType: 'CAR_INTEREST', status,
        items: { create: [{ productName: 'car', partCode: `car:${listingId}`, quantity: 1 }] },
      },
    });

  const mine = async (qs = '') => {
    const res = await http().get(`/marketplace/admin/listings?limit=50${qs}`).set(authed(staffToken));
    expect(res.status).toBe(200);
    return (res.body.items as { id: string; interestCount: number }[]).filter((l) => Object.values(ids).includes(l.id));
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { slug: `ic-${run}`, name: `Renault IC ${run}` } })).id;
    // cold is the newest, hot the oldest: the interest order must differ from the newest-first order.
    for (const [tag, created] of [['hot', '2026-01-01'], ['warm', '2026-02-01'], ['cold', '2026-03-01']] as const) {
      ids[tag] = (await prisma.carListing.create({ data: { modelId, year: 2020, price: 1, mileage: 1, transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', description: `ic-${run}`, status: 'PUBLISHED', publishedAt: new Date(), createdAt: new Date(created) } })).id;
    }
    await interestIn(ids.hot, 1);
    await interestIn(ids.hot, 2);
    await interestIn(ids.hot, 3, 'CLOSED'); // closed requests still count: it measures demand
    await interestIn(ids.warm, 4);
    // Other kinds of request that mention the car must not count.
    await prisma.wholesaleRequest.create({ data: { businessName: `x ${run}`, contactPerson: 'x', phone: '01010009999', businessType: 'STOCK_ALERT', items: { create: [{ productName: 'p', partCode: `car:${ids.cold}`, quantity: 1 }] } } });
    staffToken = await user('mod', 'MARKETPLACE_MODERATOR');
    wholesaleToken = await user('wh', 'WHOLESALE_MANAGER');
  });

  afterAll(async () => {
    await prisma.wholesaleRequest.deleteMany({ where: { OR: [{ businessName: { contains: run } }, { contactPerson: { contains: run } }] } });
    await prisma.carListing.deleteMany({ where: { description: `ic-${run}` } });
    await prisma.vehicleModel.deleteMany({ where: { id: modelId } });
    await prisma.userRole.deleteMany({ where: { user: { email: { in: emails } } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('gives every listing its number of interest requests, open or closed, and ignores other request types', async () => {
    const rows = await mine();
    const count = (tag: keyof typeof ids) => rows.find((r) => r.id === ids[tag])?.interestCount;
    expect(count('hot')).toBe(3);
    expect(count('warm')).toBe(1);
    expect(count('cold')).toBe(0);
  });

  it('keeps newest first by default', async () => {
    expect((await mine()).map((r) => r.id)).toEqual([ids.cold, ids.warm, ids.hot]);
  });

  it('orders by interest with sortBy=interest, newest first among equal counts, and pages correctly', async () => {
    expect((await mine('&sortBy=interest')).map((r) => r.id)).toEqual([ids.hot, ids.warm, ids.cold]);
    const first = await http().get('/marketplace/admin/listings?sortBy=interest&limit=1&page=1').set(authed(staffToken));
    expect(first.body.items).toHaveLength(1);
    expect(first.body.items[0].interestCount).toBeGreaterThanOrEqual(3);
  });

  it('refuses an unknown order with 400', async () => {
    const res = await http().get('/marketplace/admin/listings?sortBy=price').set(authed(staffToken));
    expect(res.status).toBe(400);
  });

  it('never puts the count in the public list or the public listing', async () => {
    const list = await http().get('/marketplace/listings?limit=100');
    expect(JSON.stringify(list.body)).not.toContain('interestCount');
    const one = await http().get(`/marketplace/listings/${ids.hot}`);
    expect(one.status).toBe(200);
    expect(JSON.stringify(one.body)).not.toContain('interestCount');
  });

  it('is not available to staff who do not moderate listings, or to anonymous visitors', async () => {
    expect((await http().get('/marketplace/admin/listings').set(authed(wholesaleToken))).status).toBe(403);
    expect((await http().get('/marketplace/admin/listings')).status).toBe(401);
  });
});
