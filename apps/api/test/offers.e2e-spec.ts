import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** /products/offers: visible parts with a valid sale price, buyable first, biggest discount first. */
describe('Offers (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const productIds: string[] = [];
  const http = () => request(app.getHttpServer());
  const keys = (res: request.Response) => (res.body.items as { sku: string }[]).map((x) => x.sku.replace(`OF-${run}-`, '')).filter((k) => k.length < 6);

  async function part(key: string, o: { price: number; sale?: number | null; stock?: number; reserved?: number; published?: boolean; active?: boolean }) {
    const created = await prisma.product.create({
      data: {
        sku: `OF-${run}-${key}`,
        price: o.price,
        salePrice: o.sale ?? null,
        isPublished: o.published ?? true,
        isActive: o.active ?? true,
        inventory: { create: { stock: o.stock ?? 5, reserved: o.reserved ?? 0 } },
        translations: { create: [{ locale: 'ar', name: `قطعة ${key}` }] },
      },
    });
    productIds.push(created.id);
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    await part('A', { price: 1000, sale: 100 }); // 90 % off
    await part('B', { price: 1000, sale: 10 }); // 99 % off
    await part('C', { price: 1000, sale: 5, stock: 2, reserved: 2 }); // 99.5 % off but sold out: after the buyable ones
    await part('D', { price: 100, sale: 100 }); // equal: not an offer
    await part('E', { price: 100, sale: 150 }); // above the price: not an offer
    await part('F', { price: 100, sale: 0 }); // zero: not an offer
    await part('G', { price: 100 }); // no sale price
    await part('H', { price: 1000, sale: 1, published: false }); // hidden
    await part('I', { price: 1000, sale: 1, active: false }); // switched off
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await app.close();
  });

  it('lists only valid offers of visible parts: buyable first, then the biggest discount', async () => {
    const res = await http().get('/products/offers?limit=48');
    expect(res.status).toBe(200);
    const ours = keys(res);
    expect(ours).toEqual(['B', 'A', 'C']);
    expect(res.body).toEqual(expect.objectContaining({ total: expect.any(Number), page: 1, limit: 48 }));
    expect(res.body.items[0]).toEqual(expect.objectContaining({ translations: expect.any(Array), images: expect.any(Array), inventory: expect.any(Object), salePrice: expect.anything() }));
  });

  it('can be ordered by the lowest sale price', async () => {
    const res = await http().get('/products/offers?limit=48&sort=price');
    expect(keys(res).filter((k) => k !== 'C')).toEqual(['B', 'A']);
    const prices = (res.body.items as { salePrice: string }[]).map((p) => Number(p.salePrice));
    // inside the buyable group the sale price never goes down
    const buyable = (res.body.items as { salePrice: string; inventory: { stock: number; reserved: number } }[]).filter((p) => p.inventory.stock - p.inventory.reserved > 0).map((p) => Number(p.salePrice));
    expect(buyable).toEqual([...buyable].sort((a, b) => a - b));
    expect(prices.length).toBeGreaterThan(0);
  });

  it('pages and counts the offers', async () => {
    const all = await http().get('/products/offers?limit=48');
    const total = all.body.total as number;
    expect(total).toBeGreaterThanOrEqual(3);
    const first = await http().get('/products/offers?limit=1&page=1');
    const second = await http().get('/products/offers?limit=1&page=2');
    expect(first.body.items).toHaveLength(1);
    expect(second.body.items).toHaveLength(1);
    expect(first.body.items[0].id).not.toBe(second.body.items[0].id);
    expect(first.body.total).toBe(total);
    expect(first.body.totalPages).toBe(total);
  });

  it('is cacheable and sends no order or customer data', async () => {
    const res = await http().get('/products/offers');
    expect(res.headers['cache-control']).toContain('max-age=60');
    expect(JSON.stringify(res.body)).not.toMatch(/orderNumber|guestPhone|guestName/);
  });

  it.each(['sort=hack', 'limit=0', 'limit=49', 'limit=x', 'page=0', 'page=x'])('refuses %s with 400', async (qs) => {
    expect((await http().get(`/products/offers?${qs}`)).status).toBe(400);
  });
});
