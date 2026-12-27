import { randomUUID } from 'crypto';
import { existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { MAX_IMAGE_BYTES, uploadDirFor } from '../src/vehicles/vehicle-images';
import { MAX_REPORT_BYTES } from '../src/marketplace/inspection-report';
import { createTestApp } from './create-test-app';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const JPEG = Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAEAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKwAf//Z', 'base64');

/** A seller submits a car with five to ten photos. Everything is checked before a file is written, and only a reference comes back. */
describe('Marketplace: submitting a listing (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  let modelId: string;

  const http = () => request(app.getHttpServer());
  const fields = (over: Record<string, string | undefined> = {}) => ({
    modelId, year: '2019', price: '350000', mileage: '82000', transmission: 'Manual', fuelType: 'Petrol', condition: 'Factory', color: 'red', sellerPhone: '01012345678', sellerName: 'Test Seller', trafficUnit: 'Nasr City traffic unit', trimLevel: 'SECOND', inspectionAddress: 'Nasr City, street 9', description: `ml-${run}`, ...over,
  });
  const submit = (over: Record<string, string | undefined> = {}, photos: Buffer[] = [PNG, PNG, JPEG, PNG, PNG], name = 'photo.png', report?: { data: Buffer; filename: string; contentType: string }) => {
    let req = http().post('/marketplace/listings');
    for (const [k, v] of Object.entries(fields(over))) if (v !== undefined) req = req.field(k, v);
    photos.forEach((p, i) => (req = req.attach('photos', p, { filename: `${i}-${name}`, contentType: 'image/png' })));
    if (report) req = req.attach('report', report.data, { filename: report.filename, contentType: report.contentType });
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
    expect(row).toMatchObject({ modelId, year: 2019, mileage: 82000, transmission: 'Manual', fuelType: 'Petrol', condition: 'Factory', status: 'PENDING_REVIEW' });
    expect(Number(row.price)).toBe(350000);
    expect(row.images).toHaveLength(5);
    for (const [i, img] of row.images.entries()) {
      expect(img.url).toMatch(/^\/uploads\/listings\/[0-9a-f-]{36}\.(png|jpg)$/);
      expect(existsSync(join(uploadDirFor('listings'), img.url.split('/').pop() as string))).toBe(true);
      expect(img.sortOrder).toBe(i);
    }
    expect(row.images[2].url.endsWith('.jpg')).toBe(true); // the type comes from the bytes
  });

  it.each([
    ['Factory', 'Factory'],
    ['Accidents', 'Accidents'],
    ['ExteriorPaint,InteriorPaint', 'ExteriorPaint,InteriorPaint'],
    ['Accidents, ExteriorPaint', 'ExteriorPaint,Accidents'], // typed in any order, stored in one
    ['Accidents,InteriorPaint,ExteriorPaint,Accidents', 'ExteriorPaint,InteriorPaint,Accidents'], // repeats dropped
  ])('accepts the body condition %p and stores it as %p', async (sent, stored) => {
    const res = await submit({ condition: sent });
    expect(res.status).toBe(201);
    expect((await prisma.carListing.findUniqueOrThrow({ where: { id: res.body.id } })).condition).toBe(stored);
  });

  it.each([
    ['the old word Good', 'Good'],
    ['the old word Excellent', 'Excellent'],
    ['Factory together with another', 'Factory,Accidents'],
    ['an unknown flag next to a real one', 'ExteriorPaint,Dented'],
    ['nothing', ''],
    ['only commas', ' , '],
  ])('refuses %s as a condition and writes nothing', async (_label, condition) => {
    const before = { rows: await rows(), files: files() };
    expect((await submit({ condition })).status).toBe(400);
    expect({ rows: await rows(), files: files() }).toEqual(before);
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

  it.each([5, 7, 10])('accepts %i photos, stores them in order and the first is the main one', async (count) => {
    const res = await submit({}, Array.from({ length: count }, () => PNG));
    expect(res.status).toBe(201);
    const row = await prisma.carListing.findUniqueOrThrow({ where: { id: res.body.id }, include: { images: { orderBy: { sortOrder: 'asc' } } } });
    expect(row.images).toHaveLength(count);
    expect(row.images.map((i) => i.sortOrder)).toEqual(Array.from({ length: count }, (_, i) => i));
  });

  it.each([
    ['four photos', {}, [PNG, PNG, PNG, PNG]],
    ['eleven photos', {}, Array.from({ length: 11 }, () => PNG)],
    ['no photos', {}, []],
    ['a file that is not an image', {}, [PNG, PNG, Buffer.from('<?php echo 1;'), PNG, PNG]],
    ['an empty photo', {}, [PNG, PNG, Buffer.alloc(0), PNG, PNG]],
    ['a photo with image bytes at the start that cannot be decoded', {}, [PNG, PNG, Buffer.concat([PNG.subarray(0, 20), Buffer.alloc(40, 7)]), PNG, PNG]],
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
    ['missing color', { color: undefined }],
    ['unknown color', { color: 'purple-ish' }],
    ['missing seller phone', { sellerPhone: undefined }],
    ['missing seller name', { sellerName: undefined }],
    ['one-letter seller name', { sellerName: 'A' }],
    ['missing traffic unit', { trafficUnit: undefined }],
    ['one-letter traffic unit', { trafficUnit: 'A' }],
    ['traffic unit too long', { trafficUnit: 'x'.repeat(81) }],
    ['missing trim level', { trimLevel: undefined }],
    ['unknown trim level', { trimLevel: 'FOURTH' }],
    ['lower-case trim level', { trimLevel: 'top' }],
    ['the old governorate field', { inspectionGovernorate: 'cairo' }],
    ['missing address', { inspectionAddress: undefined }],
    ['address too long', { inspectionAddress: 'x'.repeat(201) }],
    ['landline as seller phone', { sellerPhone: '0225551234' }],
    ['letters as seller phone', { sellerPhone: 'call me' }],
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

  describe('optional inspection report', () => {
    const reportFiles = () => (existsSync(uploadDirFor('reports')) ? readdirSync(uploadDirFor('reports')).length : 0);
    const pdf = { data: PDF, filename: '../../Inspection Report.pdf', contentType: 'application/pdf' };

    it('is optional: a listing without one has no report', async () => {
      const res = await submit();
      expect(res.status).toBe(201);
      const row = await prisma.carListing.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.inspectionReportUrl).toBeNull();
    });

    it('stores a PDF under a generated name, keeps a clean display name and still returns only a reference', async () => {
      const res = await submit({}, undefined, 'photo.png', pdf);
      expect(res.status).toBe(201);
      expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id', 'status']);
      const row = await prisma.carListing.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.inspectionReportUrl).toMatch(/^\/uploads\/reports\/[0-9a-f-]{36}\.pdf$/);
      expect(row.inspectionReportName).toBe('Inspection Report.pdf');
      expect(existsSync(join(uploadDirFor('reports'), row.inspectionReportUrl!.split('/').pop() as string))).toBe(true);
    });

    it('accepts a scanned report as an image, deciding the type from the bytes', async () => {
      const res = await submit({}, undefined, 'photo.png', { data: JPEG, filename: 'scan.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(201);
      const row = await prisma.carListing.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.inspectionReportUrl).toMatch(/\.jpg$/);
    });

    it('refuses a file that is not a PDF or an image, even when it claims to be one, and writes nothing', async () => {
      const before = { rows: await rows(), photos: files(), reports: reportFiles() };
      const res = await submit({}, undefined, 'photo.png', { data: Buffer.from('<html><script>alert(1)</script></html>'), filename: 'report.pdf', contentType: 'application/pdf' });
      expect(res.status).toBe(400);
      expect({ rows: await rows(), photos: files(), reports: reportFiles() }).toEqual(before);
    });

    it('refuses a report over 5 MB and writes nothing', async () => {
      const before = { rows: await rows(), photos: files(), reports: reportFiles() };
      const res = await submit({}, undefined, 'photo.png', { data: Buffer.concat([PDF, Buffer.alloc(MAX_REPORT_BYTES)]), filename: 'big.pdf', contentType: 'application/pdf' });
      expect([400, 413]).toContain(res.status);
      expect({ rows: await rows(), photos: files(), reports: reportFiles() }).toEqual(before);
    });

    it('serves the report publicly (inline or as a download) and only files it generated', async () => {
      const created = await submit({}, undefined, 'photo.png', pdf);
      const url = (await prisma.carListing.findUniqueOrThrow({ where: { id: created.body.id } })).inspectionReportUrl!;
      const view = await http().get(url);
      expect(view.status).toBe(200);
      expect(view.headers['content-type']).toMatch(/application\/pdf/);
      expect(view.headers['content-disposition']).toMatch(/^inline/);
      expect(view.headers['x-content-type-options']).toBe('nosniff');
      const save = await http().get(`${url}?download=1`);
      expect(save.headers['content-disposition']).toMatch(/^attachment/);
      expect((await http().get('/uploads/reports/..%2Fsecret.pdf')).status).toBe(404);
      expect((await http().get('/uploads/reports/not-a-generated-name.pdf')).status).toBe(404);
    });

    it('shows the report address, not the file name, on the public listing', async () => {
      const created = await submit({}, undefined, 'photo.png', pdf);
      const plain = await submit();
      await prisma.carListing.updateMany({ where: { id: { in: [created.body.id, plain.body.id] } }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
      const withReport = (await http().get(`/marketplace/listings/${created.body.id}`)).body;
      const without = (await http().get(`/marketplace/listings/${plain.body.id}`)).body;
      expect(withReport.inspectionReportUrl).toMatch(/^\/uploads\/reports\//);
      expect(withReport.inspectionReportName).toBeUndefined();
      expect(without.inspectionReportUrl).toBeNull();
      const list = (await http().get('/marketplace/listings?limit=50')).body.items as { id: string; inspectionReportUrl: string | null }[];
      expect(list.find((l) => l.id === created.body.id)?.inspectionReportUrl).toBeTruthy();
      expect(list.find((l) => l.id === plain.body.id)?.inspectionReportUrl).toBeNull();
    });
  });

  it('stores the color and the seller phone (any usual way of writing it, saved as 01XXXXXXXXX) without returning them', async () => {
    const res = await submit({ color: 'blue', sellerPhone: '+20 10 1234 5678' });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id', 'status']);
    const row = await prisma.carListing.findUnique({ where: { id: res.body.id } });
    expect(row).toMatchObject({ color: 'blue', sellerPhone: '01012345678', sellerName: 'Test Seller', trafficUnit: 'Nasr City traffic unit', trimLevel: 'SECOND', inspectionGovernorate: null, inspectionAddress: 'Nasr City, street 9' });
    await prisma.carListing.delete({ where: { id: res.body.id } });
  });

  it('accepts a listing without a description', async () => {
    const res = await submit({ description: undefined });
    expect(res.status).toBe(201);
    await prisma.carListing.delete({ where: { id: res.body.id } });
  });
});
