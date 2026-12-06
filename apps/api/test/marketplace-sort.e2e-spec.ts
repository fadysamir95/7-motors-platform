import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** The public list can be ordered by newest, price, mileage or year, with a stable order between equal values. */
describe('Marketplace: sorting the public list (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  let modelId: string;
  const idByTag: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const order = async (qs: string) => {
    const res = await http().get(`/marketplace/listings?modelId=${modelId}&limit=50&${qs}`);
    expect(res.status).toBe(200);
    return (res.body.items as { id: string }[]).map((i) => Object.keys(idByTag).find((k) => idByTag[k] === i.id));
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { slug: `ms-${run}`, name: `Renault MS ${run}` } })).id;
    // a: oldest, b: middle, c: newest; c and a share a price, a and b share a year.
    const rows = [
      { tag: 'a', price: 300000, mileage: 90000, year: 2018, created: '2026-01-01T00:00:00Z' },
      { tag: 'b', price: 500000, mileage: 10000, year: 2018, created: '2026-02-01T00:00:00Z' },
      { tag: 'c', price: 300000, mileage: 50000, year: 2022, created: '2026-03-01T00:00:00Z' },
    ];
    for (const r of rows) {
      const l = await prisma.carListing.create({
        data: { modelId, year: r.year, price: r.price, mileage: r.mileage, transmission: 'Manual', fuelType: 'Petrol', condition: 'Good', description: `ms-${run}`, status: 'PUBLISHED', publishedAt: new Date(), createdAt: new Date(r.created) },
      });
      idByTag[r.tag] = l.id;
    }
  });

  afterAll(async () => {
    await prisma.carListing.deleteMany({ where: { description: `ms-${run}` } });
    await prisma.vehicleModel.deleteMany({ where: { id: modelId } });
    await app.close();
  });

  it('keeps newest first by default and with sortBy=newest', async () => {
    expect(await order('')).toEqual(['c', 'b', 'a']);
    expect(await order('sortBy=newest')).toEqual(['c', 'b', 'a']);
  });

  it('orders by price, with the newer listing first when prices are equal', async () => {
    expect(await order('sortBy=priceAsc')).toEqual(['c', 'a', 'b']);
    expect(await order('sortBy=priceDesc')).toEqual(['b', 'c', 'a']);
  });

  it('orders by mileage and by year', async () => {
    expect(await order('sortBy=mileageAsc')).toEqual(['b', 'c', 'a']);
    expect(await order('sortBy=yearDesc')).toEqual(['c', 'b', 'a']);
  });

  it('sorts across pages, not only inside one page', async () => {
    const first = await http().get(`/marketplace/listings?modelId=${modelId}&sortBy=priceDesc&limit=1&page=1`);
    const last = await http().get(`/marketplace/listings?modelId=${modelId}&sortBy=priceDesc&limit=1&page=3`);
    expect(first.body.items[0].id).toBe(idByTag.b);
    expect(last.body.items[0].id).toBe(idByTag.a);
  });

  it.each(['price', 'createdAt; DROP TABLE x', 'constructor', '__proto__', ''])('refuses the unknown order %j with 400', async (bad) => {
    const res = await http().get('/marketplace/listings').query({ sortBy: bad });
    expect(res.status).toBe(400);
  });
});
