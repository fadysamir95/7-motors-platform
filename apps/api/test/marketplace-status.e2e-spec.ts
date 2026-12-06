import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { CarListingStatus, RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** A moderator can move a listing along its states, and undo "sold" or "expired" by publishing it again. */
describe('Marketplace: listing status changes (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const listingIds: string[] = [];
  let modelId: string;
  let staff: string;
  let customer: string;

  const http = () => request(app.getHttpServer());
  const move = (id: string, body: unknown, token = staff) => http().patch(`/marketplace/admin/listings/${id}/status`).set({ Authorization: `Bearer ${token}` }).send(body as object);

  async function listing(status: CarListingStatus, extra: { publishedAt?: Date | null; soldAt?: Date | null; rejectionReason?: string } = {}) {
    const l = await prisma.carListing.create({
      data: {
        modelId, year: 2020, price: 400000, mileage: 1000, transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', color: 'silver', sellerPhone: '01055566677', sellerName: 'Staff Only Name', inspectionGovernorate: 'cairo', inspectionAddress: 'Somewhere 1', description: `ms-${run}`, status,
        publishedAt: extra.publishedAt === undefined ? (status === 'PUBLISHED' || status === 'SOLD' ? new Date('2026-01-01') : null) : extra.publishedAt,
        soldAt: extra.soldAt === undefined ? (status === 'SOLD' ? new Date('2026-02-01') : null) : extra.soldAt,
        rejectionReason: extra.rejectionReason,
        images: { create: [0, 1, 2, 3, 4].map((n) => ({ url: `/uploads/listings/${randomUUID()}.jpg`, sortOrder: n })) },
      },
    });
    listingIds.push(l.id);
    return l.id;
  }
  const row = (id: string) => prisma.carListing.findUniqueOrThrow({ where: { id } });
  const history = (id: string) => prisma.carListingStatusHistory.findMany({ where: { listingId: id }, orderBy: { createdAt: 'asc' } });

  async function user(role?: RoleName) {
    const email = `ms-${role ?? 'cust'}-${run}@example.test`;
    emails.push(email);
    const reg = await http().post('/auth/register').send({ email, password: PASSWORD });
    if (role) {
      const existing = await prisma.role.findUnique({ where: { name: role } });
      const r = existing ?? (await prisma.role.create({ data: { name: role } }));
      if (!existing) createdRoles.push(role);
      await prisma.userRole.create({ data: { userId: reg.body.user.id, roleId: r.id } });
    }
    return reg.body.accessToken as string;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { slug: `ms-${run}`, name: `Renault MS ${run}` } })).id;
    staff = await user('MARKETPLACE_MODERATOR');
    customer = await user();
  });

  afterAll(async () => {
    await prisma.carListing.deleteMany({ where: { id: { in: listingIds } } });
    await prisma.vehicleModel.deleteMany({ where: { id: { in: [modelId] } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('marks a published listing sold, then a mistake is undone by publishing it again (sold date cleared, first publish date kept)', async () => {
    const id = await listing('PUBLISHED');
    const sold = await move(id, { status: 'SOLD' });
    expect(sold.status).toBe(200);
    expect((await row(id)).soldAt).not.toBeNull();
    expect((await http().get(`/marketplace/listings/${id}`)).body.status).toBe('SOLD');

    const back = await move(id, { status: 'PUBLISHED', note: 'sold by mistake' });
    expect(back.status).toBe(200);
    const after = await row(id);
    expect(after.status).toBe('PUBLISHED');
    expect(after.soldAt).toBeNull();
    expect(after.publishedAt?.toISOString()).toBe(new Date('2026-01-01').toISOString());
    expect((await http().get(`/marketplace/listings/${id}`)).body.status).toBe('PUBLISHED');
    expect((await history(id)).map((h) => h.status)).toEqual(['SOLD', 'PUBLISHED']);
    expect((await history(id))[1].note).toBe('sold by mistake');
  });

  it('an expired listing can be published again', async () => {
    const id = await listing('EXPIRED', { publishedAt: new Date('2026-01-01') });
    expect((await move(id, { status: 'PUBLISHED' })).status).toBe(200);
    expect((await row(id)).status).toBe('PUBLISHED');
  });

  it('the review path still works: pending -> approved -> published, and rejected -> approved clears the reason', async () => {
    const id = await listing('PENDING_REVIEW');
    expect((await move(id, { status: 'APPROVED' })).status).toBe(200);
    const published = await move(id, { status: 'PUBLISHED' });
    expect(published.status).toBe(200);
    expect((await row(id)).publishedAt).not.toBeNull();
    const rejected = await listing('PENDING_REVIEW');
    expect((await move(rejected, { status: 'REJECTED', rejectionReason: 'photos are blurry' })).status).toBe(200);
    expect((await row(rejected)).rejectionReason).toBe('photos are blurry');
    expect((await move(rejected, { status: 'APPROVED' })).status).toBe(200);
    expect((await row(rejected)).rejectionReason).toBeNull();
  });

  it.each<[string, CarListingStatus, CarListingStatus]>([
    ['sold to approved', 'SOLD', 'APPROVED'],
    ['sold to sold (a repeat)', 'SOLD', 'SOLD'],
    ['pending straight to sold', 'PENDING_REVIEW', 'SOLD'],
    ['pending straight to published', 'PENDING_REVIEW', 'PUBLISHED'],
    ['published back to pending', 'PUBLISHED', 'PENDING_REVIEW'],
    ['expired to sold', 'EXPIRED', 'SOLD'],
  ])('refuses %s with 409 and changes nothing', async (_name, from, to) => {
    const id = await listing(from);
    const before = await row(id);
    expect((await move(id, { status: to })).status).toBe(409);
    expect((await row(id)).status).toBe(before.status);
    expect(await history(id)).toHaveLength(0);
  });

  it('two simultaneous "sold" clicks apply once', async () => {
    const id = await listing('PUBLISHED');
    const results = await Promise.all([move(id, { status: 'SOLD' }), move(id, { status: 'SOLD' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await history(id)).toHaveLength(1);
  });

  it('validates the body and the caller', async () => {
    const id = await listing('PUBLISHED');
    expect((await move(id, { status: 'NOPE' })).status).toBe(400);
    expect((await move(id, {})).status).toBe(400);
    expect((await move(id, { status: 'SOLD', extra: 1 })).status).toBe(400);
    expect((await move(randomUUID(), { status: 'SOLD' })).status).toBe(404);
    expect((await move(id, { status: 'SOLD' }, customer)).status).toBe(403);
    expect((await http().patch(`/marketplace/admin/listings/${id}/status`).send({ status: 'SOLD' })).status).toBe(401);
    expect((await row(id)).status).toBe('PUBLISHED');
  });

  it('shows the seller phone and the color to staff on the admin list, and to nobody else', async () => {
    const id = await listing('PENDING_REVIEW');
    const asStaff = await http().get('/marketplace/admin/listings?limit=50').set('Authorization', `Bearer ${staff}`);
    expect(asStaff.status).toBe(200);
    expect(asStaff.body.items.find((l: { id: string }) => l.id === id)).toMatchObject({ sellerPhone: '01055566677', sellerName: 'Staff Only Name', color: 'silver' });
    expect((await http().get('/marketplace/admin/listings').set('Authorization', `Bearer ${customer}`)).status).toBe(403);
    expect((await http().get('/marketplace/admin/listings')).status).toBe(401);
    expect(JSON.stringify((await http().get('/marketplace/listings?limit=50')).body)).not.toContain('01055566677');
    expect(JSON.stringify((await http().get('/marketplace/listings?limit=50')).body)).not.toContain('Staff Only Name');
  });
});
