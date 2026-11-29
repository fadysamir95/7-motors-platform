import { randomUUID } from 'crypto';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { MAX_IMAGE_BYTES, uploadDirFor } from '../src/vehicles/vehicle-images';
import { createTestApp } from './create-test-app';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

/** A seller submits a car with exactly five photos. Everything is checked before a file is written, and only a reference comes back. */
describe('Marketplace: submitting a listing (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  let modelId: string;

  const http = () => request(app.getHttpServer());
  const fields = (over: Record<string, string | undefined> = {}) => ({
    modelId, year: '2019', price: '350000', mileage: '82000', transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', description: `ml-${run}`, ...over,
  });
  const submit = (over: Record<string, string | undefined> = {}, photos: Buffer[] = [PNG, PNG, JPEG, PNG, PNG], name = 'photo.png') => {
    let req = http().post('/marketplace/listings');
    for (const [k, v] of Object.entries(fields(over))) if (v !== undefined) req = req.field(k, v);
    photos.forEach((p, i) => (req = req.attach('photos', p, { filename: `${i}-${name}`, contentType: 'image/png' })));
    return req;
  };
  const files = () => (existsSync(uploadDirFor('listings')) ? readdirSync(uploadDirFor('listings')).length : 0);
  const rows = () => prisma.carListing.count({ where: { description: `ml-${run}` } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { slug: `ml-${run}`, name: `Renault ML ${run}` } })).id;
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { type: 'CAR_LISTING_SUBMITTED', body: { contains: '350000' }, userId: null } });
    await prisma.carListing.deleteMany({ where: { description: `ml-${run}` } });
    await prisma.vehicleModel.deleteMany({ where: { id: modelId } });
    await app.close();
  });

  it('stores five photos under generated names, queues the listing for review and returns only a reference', async () => {
    const res = await submit();
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id', 'status']);
    expect(res.body.status).toBe('PENDING_REVIEW');

    const row = await prisma.carListing.findUniqueOrThrow({ where: { id: res.body.id }, include: { images: { orderBy: { sortOrder: 'asc' } } } });
    expect(row).toMatchObject({ modelId, year: 2019, mileage: 82000, transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', status: 'PENDING_REVIEW' });
    expect(Number(row.price)).toBe(350000);
    expect(row.images).toHaveLength(5);
    for (const [i, img] of row.images.entries()) {
      expect(img.url).toMatch(/^\/uploads\/listings\/[0-9a-f-]{36}\.(png|jpg)$/);
      expect(existsSync(join(uploadDirFor('listings'), img.url.split('/').pop() as string))).toBe(true);
      expect(img.sortOrder).toBe(i);
    }
    expect(row.images[2].url.endsWith('.jpg')).toBe(true); // the type comes from the bytes
  });

  it('serves the stored photo publicly with safe headers', async () => {
    const created = await submit();
    const row = await prisma.carListing.findUniqueOrThrow({ where: { id: created.body.id }, include: { images: true } });
    const res = await http().get(row.images[0].url);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect((await http().get('/uploads/listings/..%2f..%2fpackage.json')).status).toBe(404);
    expect((await http().get(`/uploads/listings/${randomUUID()}.png`)).status).toBe(404);
  });

  it('alerts the staff with the year and price only', async () => {
    const res = await submit({ price: '350000' });
    const alerts = await prisma.notification.findMany({ where: { type: 'CAR_LISTING_SUBMITTED', userId: null } });
    const mine = alerts.find((n) => (n.data as { listingId?: string } | null)?.listingId === res.body.id);
    expect(mine?.body).toBe('2019 · 350000 EGP');
  });

  it.each([
    ['four photos', {}, [PNG, PNG, PNG, PNG]],
    ['six photos', {}, [PNG, PNG, PNG, PNG, PNG, PNG]],
    ['no photos', {}, []],
    ['a file that is not an image', {}, [PNG, PNG, Buffer.from('<?php echo 1;'), PNG, PNG]],
    ['an empty photo', {}, [PNG, PNG, Buffer.alloc(0), PNG, PNG]],
  ] as [string, Record<string, string>, Buffer[]][])('rejects %s with 400 and writes nothing', async (_label, over, photos) => {
    const before = { rows: await rows(), files: files() };
    const res = await submit(over, photos);
    expect(res.status).toBe(400);
    expect({ rows: await rows(), files: files() }).toEqual(before);
  });

  it('rejects a photo over the size limit and writes nothing', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    const before = { rows: await rows(), files: files() };
    const res = await submit({}, [PNG, PNG, big, PNG, PNG]);
    expect([400, 413]).toContain(res.status);
    expect({ rows: await rows(), files: files() }).toEqual(before);
  });

  it.each([
    ['missing model', { modelId: undefined }],
    ['non-UUID model', { modelId: '12' }],
    ['unknown model', { modelId: randomUUID() }],
    ['year in the future', { year: String(new Date().getFullYear() + 3) }],
    ['year too old', { year: '1950' }],
    ['non-numeric year', { year: 'abc' }],
    ['zero price', { price: '0' }],
    ['negative mileage', { mileage: '-5' }],
    ['absurd mileage', { mileage: '99999999' }],
    ['unknown transmission', { transmission: 'CVT' }],
    ['unknown fuel', { fuelType: 'Steam' }],
    ['unknown condition', { condition: 'Used' }],
    ['description too long', { description: 'x'.repeat(2001) }],
    ['unknown field', { status: 'PUBLISHED' }],
  ])('rejects %s with 400 and writes nothing', async (_label, over) => {
    const before = { rows: await rows(), files: files() };
    const res = await submit(over as Record<string, string | undefined>);
    expect(res.status).toBe(400);
    expect({ rows: await rows(), files: files() }).toEqual(before);
  });

  it('no longer accepts the old JSON body with links or base64 photos', async () => {
    const before = await rows();
    const res = await http().post('/marketplace/listings').send({ ...fields(), year: 2019, price: 350000, mileage: 1000, images: Array.from({ length: 5 }, () => 'https://example.test/a.jpg') });
    expect(res.status).toBe(400);
    expect(await rows()).toBe(before);
  });

  it('accepts a listing without a description', async () => {
    const res = await submit({ description: undefined });
    expect(res.status).toBe(201);
    await prisma.carListing.delete({ where: { id: res.body.id } });
  });
});
