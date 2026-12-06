import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { CarListingStatus, RoleName } from '@prisma/client';
import request from 'supertest';
import { MarketplaceService } from '../src/marketplace/marketplace.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

const DAY = 86_400_000;

/** A published listing is public for 30, 60 or 90 days, can be extended, taken off the site, expired by the job, or deleted. */
describe('Marketplace: publishing period, pause and delete (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const listingIds: string[] = [];
  let modelId: string;
  let moderator: string;
  let admin: string;
  let customer: string;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const move = (id: string, body: unknown, token = moderator) => http().patch(`/marketplace/admin/listings/${id}/status`).set(auth(token)).send(body as object);
  const extend = (id: string, body: unknown, token = moderator) => http().patch(`/marketplace/admin/listings/${id}/extend`).set(auth(token)).send(body as object);
  const row = (id: string) => prisma.carListing.findUniqueOrThrow({ where: { id } });
  const daysFromNow = (d: Date | null) => Math.round(((d as Date).getTime() - Date.now()) / DAY);
  const publicIds = async () => ((await http().get('/marketplace/listings?limit=50')).body.items as { id: string }[]).map((i) => i.id);

  async function listing(status: CarListingStatus, extra: { expiresAt?: Date | null; images?: string[] } = {}) {
    const l = await prisma.carListing.create({
      data: {
        modelId, year: 2020, price: 400000, mileage: 1000, transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', color: 'silver', sellerPhone: '01055566677', sellerName: 'Name', inspectionGovernorate: 'cairo', inspectionAddress: 'Somewhere 1', description: `ex-${run}`, status,
        publishedAt: status === 'PUBLISHED' ? new Date() : null,
        expiresAt: extra.expiresAt ?? null,
        images: { create: (extra.images ?? [0, 1, 2, 3, 4].map(() => `/uploads/listings/${randomUUID()}.jpg`)).map((url, i) => ({ url, sortOrder: i })) },
        statusHistory: { create: [{ status }] },
      },
    });
    listingIds.push(l.id);
    return l.id;
  }

  async function user(role?: RoleName) {
    const email = `ex-${role ?? 'cust'}-${run}@example.test`;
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
    modelId = (await prisma.vehicleModel.create({ data: { slug: `ex-${run}`, name: `Renault EX ${run}` } })).id;
    moderator = await user('MARKETPLACE_MODERATOR');
    admin = await user('ADMIN');
    customer = await user();
  });

  afterAll(async () => {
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

  it.each([[undefined, 30], [30, 30], [60, 60], [90, 90]])('publishing with days=%s ends the listing in %i days', async (days, expected) => {
    const id = await listing('APPROVED');
    const res = await move(id, { status: 'PUBLISHED', ...(days ? { days } : {}) });
    expect(res.status).toBe(200);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(expected);
  });

  it.each([['45'], ['0'], ['-30'], ['abc']])('refuses days=%s with 400 and changes nothing', async (days) => {
    const id = await listing('APPROVED');
    expect((await move(id, { status: 'PUBLISHED', days })).status).toBe(400);
    expect((await row(id)).status).toBe('APPROVED');
  });

  it('extends from the end date, not from today, and writes a history line', async () => {
    const id = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + 10 * DAY) });
    expect((await extend(id, { days: 60 })).status).toBe(200);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(70);
    const notes = (await prisma.carListingStatusHistory.findMany({ where: { listingId: id } })).map((h) => h.note);
    expect(notes.some((n) => n?.startsWith('Extended by 60 days'))).toBe(true);
  });

  describe('undoing an extension', () => {
    const undo = (id: string, token = moderator) => http().patch(`/marketplace/admin/listings/${id}/undo-extension`).set(auth(token));

    it('puts the end date back, writes a history line, and cannot be undone twice', async () => {
      const before = new Date(Date.now() + 10 * DAY);
      const id = await listing('PUBLISHED', { expiresAt: before });
      await extend(id, { days: 90 });
      expect(daysFromNow((await row(id)).expiresAt)).toBe(100);
      expect((await undo(id)).status).toBe(200);
      expect((await row(id)).expiresAt?.getTime()).toBe(before.getTime());
      const notes = (await prisma.carListingStatusHistory.findMany({ where: { listingId: id }, orderBy: { createdAt: 'asc' } })).map((h) => h.note);
      expect(notes.at(-1)).toBe('Extension undone');
      expect((await undo(id)).status).toBe(409);
      expect((await row(id)).expiresAt?.getTime()).toBe(before.getTime());
    });

    it('goes back to the end date the listing had even when it was already over', async () => {
      const over = new Date(Date.now() - 3 * DAY);
      const id = await listing('PUBLISHED', { expiresAt: over });
      await extend(id, { days: 30 });
      expect((await undo(id)).status).toBe(200);
      expect((await row(id)).expiresAt?.getTime()).toBe(over.getTime());
    });

    it('is refused when something else happened since, when nothing was extended, and for the wrong caller', async () => {
      const id = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + 5 * DAY) });
      expect((await undo(id)).status).toBe(409);
      await extend(id, { days: 30 });
      await move(id, { status: 'SOLD' });
      expect((await undo(id)).status).toBe(409);
      const other = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + 5 * DAY) });
      await extend(other, { days: 30 });
      expect((await undo(other, customer)).status).toBe(403);
      expect((await http().patch(`/marketplace/admin/listings/${other}/undo-extension`)).status).toBe(401);
      expect((await undo(randomUUID())).status).toBe(404);
      expect(daysFromNow((await row(other)).expiresAt)).toBe(35);
    });

    it('lets the admin list say whether the latest line is an extension', async () => {
      const id = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + 5 * DAY) });
      await extend(id, { days: 30 });
      const res = await http().get('/marketplace/admin/listings?limit=50').set(auth(moderator));
      const item = res.body.items.find((l: { id: string }) => l.id === id);
      expect(item.statusHistory).toHaveLength(1);
      expect(item.statusHistory[0].note).toMatch(/^Extended by 30 days/);
    });
  });

  it('extends from now when the end date has already passed', async () => {
    const id = await listing('PUBLISHED', { expiresAt: new Date(Date.now() - 5 * DAY) });
    expect((await extend(id, { days: 30 })).status).toBe(200);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(30);
  });

  it('refuses to extend a listing that is not published, with a bad number of days, or from a customer', async () => {
    const approved = await listing('APPROVED');
    const published = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + DAY) });
    expect((await extend(approved, { days: 30 })).status).toBe(409);
    expect((await extend(published, { days: 45 })).status).toBe(400);
    expect((await extend(published, {})).status).toBe(400);
    expect((await extend(randomUUID(), { days: 30 })).status).toBe(404);
    expect((await extend(published, { days: 30 }, customer)).status).toBe(403);
    expect((await http().patch(`/marketplace/admin/listings/${published}/extend`).send({ days: 30 })).status).toBe(401);
    expect(daysFromNow((await row(published)).expiresAt)).toBe(1);
  });

  it('counts two simultaneous extensions once (one 200, one 409)', async () => {
    const id = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + 5 * DAY) });
    const results = await Promise.all([extend(id, { days: 30 }), extend(id, { days: 30 })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(35);
  });

  it('hides a listing from the public the moment its end date passes, and lists it before', async () => {
    const live = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + DAY) });
    const over = await listing('PUBLISHED', { expiresAt: new Date(Date.now() - 1000) });
    const ids = await publicIds();
    expect(ids).toContain(live);
    expect(ids).not.toContain(over);
    expect((await http().get(`/marketplace/listings/${live}`)).status).toBe(200);
    expect((await http().get(`/marketplace/listings/${over}`)).status).toBe(404);
  });

  it('the job marks overdue published listings as expired once, with a history line, and leaves the others alone', async () => {
    const over = await listing('PUBLISHED', { expiresAt: new Date(Date.now() - 1000) });
    const live = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + DAY) });
    const service = app.get(MarketplaceService);
    expect(await service.expireOverdue()).toBeGreaterThanOrEqual(1);
    expect((await row(over)).status).toBe('EXPIRED');
    expect((await row(live)).status).toBe('PUBLISHED');
    expect(await service.expireOverdue()).toBe(0);
    const history = await prisma.carListingStatusHistory.findMany({ where: { listingId: over, status: 'EXPIRED' } });
    expect(history).toHaveLength(1);
    expect(history[0].note).toBe('Publishing period ended');
  });

  it('an expired listing can be published again for a chosen period', async () => {
    const id = await listing('EXPIRED', { expiresAt: new Date(Date.now() - 10 * DAY) });
    expect((await move(id, { status: 'PUBLISHED', days: 90 })).status).toBe(200);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(90);
    expect(await publicIds()).toContain(id);
  });

  it('undoing "sold" keeps the time that was left; a new period replaces it', async () => {
    const id = await listing('SOLD', { expiresAt: new Date(Date.now() + 20 * DAY) });
    expect((await move(id, { status: 'PUBLISHED' })).status).toBe(200);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(20);
    await move(id, { status: 'SOLD' });
    expect((await move(id, { status: 'PUBLISHED', days: 60 })).status).toBe(200);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(60);
  });

  it('a published listing can be taken off the site without being sold, and published again later', async () => {
    const id = await listing('PUBLISHED', { expiresAt: new Date(Date.now() + 20 * DAY) });
    expect((await move(id, { status: 'APPROVED', note: 'paused' })).status).toBe(200);
    const paused = await row(id);
    expect(paused).toMatchObject({ status: 'APPROVED', soldAt: null, expiresAt: null });
    expect(await publicIds()).not.toContain(id);
    expect((await http().get(`/marketplace/listings/${id}`)).status).toBe(404);
    expect((await move(id, { status: 'PUBLISHED', days: 30 })).status).toBe(200);
    expect(daysFromNow((await row(id)).expiresAt)).toBe(30);
    expect(await publicIds()).toContain(id);
  });

  describe('deleting', () => {
    const del = (id: string, token = admin) => http().delete(`/marketplace/admin/listings/${id}`).set(auth(token));

    it('removes the listing, its photos and its history, for an admin', async () => {
      const id = await listing('PENDING_REVIEW');
      expect((await del(id)).status).toBe(200);
      expect(await prisma.carListing.findUnique({ where: { id } })).toBeNull();
      expect(await prisma.carListingImage.count({ where: { listingId: id } })).toBe(0);
      expect(await prisma.carListingStatusHistory.count({ where: { listingId: id } })).toBe(0);
      expect((await del(id)).status).toBe(404);
    });

    it('is refused for a moderator, a customer and an anonymous caller, and nothing is deleted', async () => {
      const id = await listing('PENDING_REVIEW');
      expect((await del(id, moderator)).status).toBe(403);
      expect((await del(id, customer)).status).toBe(403);
      expect((await http().delete(`/marketplace/admin/listings/${id}`)).status).toBe(401);
      expect(await prisma.carListing.findUnique({ where: { id } })).not.toBeNull();
    });
  });
});
