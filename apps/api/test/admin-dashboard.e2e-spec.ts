import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { versionExtras } from './vehicle-helper';

/** Supporting API behaviour of the staff dashboard: overview counts, capped lists, wholesale kinds, vehicle models. */
describe('Admin dashboard API (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  let adminToken: string;
  let inventoryToken: string;
  let moderatorToken: string;
  const orderIds: string[] = [];
  const modelIds: string[] = [];

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function user(label: string, roleName: RoleName) {
    const email = `dash-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: roleName } });
    const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
    if (!existing) createdRoles.push(roleName);
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    adminToken = await user('admin', 'ADMIN');
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
    moderatorToken = await user('moderator', 'MARKETPLACE_MODERATOR');
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.wholesaleRequest.deleteMany({ where: { businessName: { startsWith: `DASH-${run}` } } });
    await prisma.vehicleModel.deleteMany({ where: { OR: [{ id: { in: modelIds } }, { slug: { startsWith: `dash-${run}` } }] } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  describe('overview', () => {
    it('is open to every staff role, closed to customers, and counts orders by status', async () => {
      const before = await http().get('/dashboard/overview').set(authed(adminToken));
      expect(before.status).toBe(200);
      const base = (before.body.ordersByStatus ?? {}) as Record<string, number>;
      for (const [i, status] of (['PENDING_PAYMENT', 'PENDING_PAYMENT', 'DELIVERED'] as const).entries()) {
        const o = await prisma.order.create({
          data: { orderNumber: `DASH-${run}-${i}`, status, paymentStatus: 'PENDING', paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', subtotal: 10, tax: 0, shippingFee: 0, total: 10 },
        });
        orderIds.push(o.id);
      }
      const after = await http().get('/dashboard/overview').set(authed(moderatorToken));
      expect(after.status).toBe(200);
      expect(after.body.ordersByStatus.PENDING_PAYMENT).toBe((base.PENDING_PAYMENT ?? 0) + 2);
      expect(after.body.ordersByStatus.DELIVERED).toBe((base.DELIVERED ?? 0) + 1);
      expect(after.body.totalOrders).toBe(before.body.totalOrders + 3);

      const customer = await http().post('/auth/register').send({ email: `dash-${run}-cust@example.test`, password: PASSWORD });
      emails.push(`dash-${run}-cust@example.test`);
      expect((await http().get('/dashboard/overview').set(authed(customer.body.accessToken))).status).toBe(403);
      expect((await http().get('/dashboard/overview')).status).toBe(401);
    });
  });

  describe('lists never return more than 100 rows', () => {
    it.each(['/orders', '/bookings', '/marketplace/admin/listings', '/wholesale/requests'])('%s?limit=100000', async (path) => {
      const res = await http().get(`${path}?limit=100000`).set(authed(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.limit).toBe(100);
      expect(res.body.items.length).toBeLessThanOrEqual(100);
    });

    it('treats a missing, zero or junk page size as the default', async () => {
      expect((await http().get('/orders?limit=abc&page=-4').set(authed(adminToken))).body).toMatchObject({ limit: 20, page: 1 });
      expect((await http().get('/orders?limit=0').set(authed(adminToken))).body.limit).toBe(20);
    });
  });

  describe('wholesale list kinds', () => {
    it('separates shoppers\' part requests from wholesale requests', async () => {
      const base = { contactPerson: 'Omar', phone: '01012345678', address: '12 Test St, Cairo' };
      await http().post('/wholesale/requests').send({ ...base, businessName: `DASH-${run} Garage`, items: [{ productName: 'Pads', quantity: 3 }] }).expect(201);
      await http().post('/wholesale/parts-requests').send({ fullName: `DASH-${run} Shopper`, phone: '01012345678', partName: 'Mirror' }).expect(201);
      const names = async (type: string) => ((await http().get(`/wholesale/requests?type=${type}&limit=100`).set(authed(adminToken))).body.items as { businessName: string }[]).map((r) => r.businessName).filter((n) => n.startsWith(`DASH-${run}`)).sort();
      expect(await names('parts')).toEqual([`DASH-${run} Shopper`]);
      expect(await names('wholesale')).toEqual([`DASH-${run} Garage`]);
      expect((await names('')).length).toBe(2);
    });
  });

  describe('vehicle models', () => {
    const create = async (token: string, body: Record<string, unknown>) => http().post('/vehicles').set(authed(token)).send({ ...(await versionExtras(app.getHttpServer(), token)), ...body });

    it('lets inventory managers add a model and answers 409 for a taken short name', async () => {
      const slug = `dash-${run}-model`;
      const res = await create(inventoryToken, { name: 'Renault Dash Test', slug });
      expect(res.status).toBe(201);
      modelIds.push(res.body.id);
      expect((await create(inventoryToken, { name: 'Another', slug })).status).toBe(409);
    });

    it.each([
      ['an upper-case short name', { name: 'X', slug: 'Megane' }],
      ['spaces in the short name', { name: 'X', slug: 'mega ne' }],
      ['a double dash', { name: 'X', slug: 'a--b' }],
      ['an empty name', { name: '', slug: 'ok-slug' }],
      ['a very long name', { name: 'x'.repeat(81), slug: 'ok-slug' }],
      ['a javascript: image', { name: 'X', slug: 'ok-slug', imageUrl: 'javascript:alert(1)' }],
      ['an unknown field', { name: 'X', slug: 'ok-slug', id: 'forced' }],
    ])('refuses %s', async (_label, body) => {
      expect((await create(adminToken, body)).status).toBe(400);
    });

    it('lets staff hide and show a model, and only administrators delete one', async () => {
      const slug = `dash-${run}-hide`;
      const id = (await create(adminToken, { name: 'Hide me', slug })).body.id as string;
      modelIds.push(id);
      const off = await http().patch(`/vehicles/${id}`).set(authed(inventoryToken)).send({ name: 'Hide me', slug, isActive: false });
      expect(off.body.isActive).toBe(false);
      const publicList = await http().get('/vehicles?active=true');
      expect((publicList.body as { slug: string }[]).some((m) => m.slug === slug)).toBe(false);
      expect((await http().delete(`/vehicles/${id}`).set(authed(inventoryToken))).status).toBe(403);
      expect((await http().delete(`/vehicles/${id}`).set(authed(adminToken))).status).toBe(200);
    });

    it('accepts a one-field update (the visibility switch) and still validates what is sent', async () => {
      const slug = `dash-${run}-part`;
      const id = (await create(adminToken, { name: 'Partial', slug })).body.id as string;
      modelIds.push(id);
      const patch = (body: Record<string, unknown>) => http().patch(`/vehicles/${id}`).set(authed(inventoryToken)).send(body);
      const off = await patch({ isActive: false });
      expect(off.status).toBe(200);
      expect(off.body).toMatchObject({ isActive: false, name: 'Partial', slug });
      expect((await patch({ name: 'Renamed' })).body).toMatchObject({ name: 'Renamed', slug, isActive: false });
      expect((await patch({ name: '' })).status).toBe(400);
      expect((await patch({ slug: 'Bad Slug' })).status).toBe(400);
      expect((await patch({ id: 'x' })).status).toBe(400);
    });

    it('answers 409 instead of a server error when a model that is still in use is deleted', async () => {
      const id = (await create(adminToken, { name: 'In use', slug: `dash-${run}-used` })).body.id as string;
      modelIds.push(id);
      const listing = await prisma.carListing.create({
        data: { modelId: id, year: 2020, price: 1, mileage: 1, transmission: 'Manual', fuelType: 'Petrol', condition: 'Used' },
      });
      try {
        expect((await http().delete(`/vehicles/${id}`).set(authed(adminToken))).status).toBe(409);
        expect(await prisma.vehicleModel.count({ where: { id } })).toBe(1);
      } finally {
        await prisma.carListing.delete({ where: { id: listing.id } });
      }
    });
  });
});
