import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** "I am interested in this car": a buyer leaves a contact for a published listing; staff see it in the wholesale list. */
describe('Car interest (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `Pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const listingIds: string[] = [];
  let modelId: string;
  let published: string;
  let sold: string;
  let pending: string;
  let staffToken: string;
  let customerToken: string;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const interest = (listingId: string, extra: Record<string, unknown> = {}) =>
    http().post('/wholesale/car-interest').send({ listingId, fullName: `Buyer ${run}`, phone: '01012345678', ...extra });

  async function user(label: string, roleName?: RoleName) {
    const email = `ci-${run}-${label}@example.test`;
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

  const listing = async (status: 'PUBLISHED' | 'SOLD' | 'PENDING_REVIEW') => {
    const l = await prisma.carListing.create({
      data: { modelId, year: 2019, price: 350000, mileage: 90000, transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', status },
    });
    listingIds.push(l.id);
    return l.id;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { name: `CI Model ${run}`, slug: `ci-model-${run}` } })).id;
    published = await listing('PUBLISHED');
    sold = await listing('SOLD');
    pending = await listing('PENDING_REVIEW');
    staffToken = await user('staff', 'WHOLESALE_MANAGER');
    customerToken = await user('customer');
  });

  afterAll(async () => {
    await prisma.wholesaleRequest.deleteMany({ where: { contactPerson: `Buyer ${run}` } });
    await prisma.notification.deleteMany({ where: { body: { contains: `CI Model ${run}` } } });
    await prisma.carListing.deleteMany({ where: { id: { in: listingIds } } });
    await prisma.vehicleModel.deleteMany({ where: { id: modelId } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('stores a request for a published car (the car in the item) and returns only a reference', async () => {
    const res = await interest(published, { email: 'buyer@example.com' });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id', 'status']);
    const row = await prisma.wholesaleRequest.findUnique({ where: { id: res.body.id }, include: { items: true } });
    expect(row).toMatchObject({ businessType: 'CAR_INTEREST', status: 'NEW', phone: '01012345678', email: 'buyer@example.com' });
    expect(row?.items[0]).toMatchObject({ partCode: `car:${published}`, productName: `CI Model ${run} 2019` });
  });

  it('the same phone asking again about the same car gets the existing request; another phone or car is a new one', async () => {
    const first = await interest(published);
    const again = await interest(published, { phone: '+20 10 1234 5678' });
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    const other = await interest(published, { phone: '01099998888' });
    expect(other.body.id).not.toBe(first.body.id);
    expect(await prisma.wholesaleRequest.count({ where: { contactPerson: `Buyer ${run}`, items: { some: { partCode: `car:${published}` } } } })).toBe(2);
  });

  it('refuses a sold car (409) and answers one 404 for a listing that is not public or does not exist', async () => {
    const before = await prisma.wholesaleRequest.count({ where: { businessType: 'CAR_INTEREST' } });
    expect((await interest(sold)).status).toBe(409);
    expect((await interest(pending)).status).toBe(404);
    expect((await interest(randomUUID())).status).toBe(404);
    expect(await prisma.wholesaleRequest.count({ where: { businessType: 'CAR_INTEREST' } })).toBe(before);
  });

  it('validates the body', async () => {
    expect((await interest('nope')).status).toBe(400);
    expect((await interest(published, { phone: 'abc' })).status).toBe(400);
    expect((await interest(published, { fullName: 'a' })).status).toBe(400);
    expect((await interest(published, { email: 'bad' })).status).toBe(400);
    expect((await interest(published, { extra: 1 })).status).toBe(400);
  });

  it('tells staff the car only, never the buyer contact', async () => {
    const notes = await prisma.notification.findMany({ where: { body: { contains: `CI Model ${run}` } } });
    expect(notes.length).toBeGreaterThan(0);
    for (const n of notes) {
      expect(n.body).not.toContain('0101');
      expect(JSON.stringify(n.data)).not.toContain('0101');
    }
  });

  it('shows in the staff list as type=cars and not under wholesale; customers cannot read the list', async () => {
    const cars = await http().get('/wholesale/requests').query({ type: 'cars', limit: 50 }).set(authed(staffToken));
    expect(cars.status).toBe(200);
    expect(cars.body.items.some((r: { contactPerson: string }) => r.contactPerson === `Buyer ${run}`)).toBe(true);
    expect(cars.body.items.every((r: { businessType: string }) => r.businessType === 'CAR_INTEREST')).toBe(true);
    const wholesale = await http().get('/wholesale/requests').query({ type: 'wholesale', limit: 50 }).set(authed(staffToken));
    expect(wholesale.body.items.some((r: { businessType: string }) => r.businessType === 'CAR_INTEREST')).toBe(false);
    expect((await http().get('/wholesale/requests').set(authed(customerToken))).status).toBe(403);
  });
});
