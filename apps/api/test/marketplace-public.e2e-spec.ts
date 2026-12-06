import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { CarListingStatus } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

const SAFE_KEYS = ['color', 'condition', 'description', 'fuelType', 'id', 'images', 'inspectionAddress', 'inspectionGovernorate', 'inspectionReportUrl', 'mileage', 'model', 'price', 'publishedAt', 'status', 'transmission', 'year'];

/** What a visitor can read of a car listing: only published or sold ones, and never anything internal. */
describe('Marketplace: public listing data (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  let modelId: string;
  let userId: string;
  const ids: Partial<Record<CarListingStatus, string>> = {};

  const http = () => request(app.getHttpServer());

  async function listing(status: CarListingStatus, extra: { rejectionReason?: string } = {}) {
    const l = await prisma.carListing.create({
      data: {
        modelId,
        createdBy: userId,
        year: 2020,
        price: 400000,
        mileage: 50000,
        transmission: 'Manual',
        fuelType: 'Petrol',
        condition: 'Good',
        color: 'red',
        sellerPhone: '01099887766',
        sellerName: 'Secret Seller Name',
        inspectionGovernorate: 'giza',
        inspectionAddress: 'Public meeting place',
        description: `mp-${run}`,
        status,
        publishedAt: status === 'PUBLISHED' || status === 'SOLD' ? new Date() : null,
        rejectionReason: extra.rejectionReason,
        images: { create: [2, 0, 1].map((n) => ({ url: `/uploads/listings/${randomUUID()}.jpg`, sortOrder: n })) },
        statusHistory: { create: [{ status, note: `internal note ${run}` }] },
      },
    });
    ids[status] = l.id;
    return l.id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { slug: `mp-${run}`, name: `Renault MP ${run}` } })).id;
    userId = (await prisma.user.create({ data: { email: `mp-${run}@example.test`, passwordHash: 'x' } })).id;
    await listing('PUBLISHED');
    await listing('SOLD');
    await listing('PENDING_REVIEW');
    await listing('APPROVED');
    await listing('REJECTED', { rejectionReason: `reason ${run}` });
    await listing('EXPIRED');
  });

  afterAll(async () => {
    await prisma.carListing.deleteMany({ where: { description: `mp-${run}` } });
    await prisma.vehicleModel.deleteMany({ where: { id: modelId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await app.close();
  });

  it.each(['PUBLISHED', 'SOLD'] as const)('shows a %s listing with its model and photos in order, and only public fields', async (status) => {
    const res = await http().get(`/marketplace/listings/${ids[status]}`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(SAFE_KEYS);
    expect(res.body.status).toBe(status);
    expect(res.body.model.name).toBe(`Renault MP ${run}`);
    expect(res.body.images.map((i: { sortOrder: number }) => i.sortOrder)).toEqual([0, 1, 2]);
    expect(Object.keys(res.body.images[0]).sort()).toEqual(['id', 'sortOrder', 'url']);
    expect(Object.keys(res.body.model).sort()).toEqual(['id', 'name', 'slug']);
  });

  it('never reveals the seller, the creating account, the rejection reason or the moderators history', async () => {
    const text = JSON.stringify((await http().get(`/marketplace/listings/${ids.PUBLISHED}`)).body);
    for (const secret of [userId, 'sellerId', 'createdBy', 'statusHistory', 'rejectionReason', 'sellerPhone', '01099887766', 'Secret Seller Name', `internal note ${run}`]) expect(text).not.toContain(secret);
  });

  it('finds the cars of the versions of a model when the model itself is chosen, and a version only finds its own', async () => {
    const child = await prisma.vehicleModel.create({ data: { slug: `mp-child-${run}`, name: `Renault MP child ${run}`, parentId: modelId } });
    const l = await prisma.carListing.create({ data: { modelId: child.id, year: 2021, price: 1, mileage: 1, transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', status: 'PUBLISHED', publishedAt: new Date() } });
    try {
      const found = (qs: string) => http().get(`/marketplace/listings?${qs}&limit=50`).then((r) => (r.body.items as { id: string }[]).map((i) => i.id));
      expect(await found(`modelId=${modelId}`)).toEqual(expect.arrayContaining([l.id, ids.PUBLISHED]));
      expect(await found(`modelId=${child.id}`)).toEqual([l.id]);
    } finally {
      await prisma.carListing.delete({ where: { id: l.id } });
      await prisma.vehicleModel.delete({ where: { id: child.id } });
    }
  });

  it.each(['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED'] as const)('answers 404 for a %s listing, as for one that does not exist', async (status) => {
    const hidden = await http().get(`/marketplace/listings/${ids[status]}`);
    const missing = await http().get(`/marketplace/listings/${randomUUID()}`);
    expect(hidden.status).toBe(404);
    expect(hidden.body).toEqual(missing.body);
  });

  it('answers 404 for an id that is not a UUID', async () => {
    expect((await http().get('/marketplace/listings/not-an-id')).status).toBe(404);
  });

  it('lists only published listings, with the same public fields and nothing internal', async () => {
    const res = await http().get('/marketplace/listings?limit=100');
    expect(res.status).toBe(200);
    const mine = (res.body.items as { id: string; status: string }[]).filter((l) => Object.values(ids).includes(l.id));
    expect(mine.map((l) => l.id)).toEqual([ids.PUBLISHED]);
    const text = JSON.stringify(res.body.items);
    for (const secret of ['sellerId', 'createdBy', 'statusHistory', 'rejectionReason', 'sellerPhone', '01099887766', 'Secret Seller Name', `internal note ${run}`, userId]) expect(text).not.toContain(secret);
    expect(Object.keys(mine[0]).sort()).toEqual(SAFE_KEYS);
  });
});
