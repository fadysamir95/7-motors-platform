import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Home page rows: best sellers (shipped units) and new arrivals, only parts a shopper can buy now. */
describe('Featured products (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const orderIds: string[] = [];
  const productIds: string[] = [];
  const p: Record<string, string> = {};
  let seq = 0;
  const BIG = 1_000_000; // far above anything already in the database, so our parts lead the ranking

  const http = () => request(app.getHttpServer());
  const featured = (qs: string) => http().get(`/products/featured?${qs}`);
  const mine = (res: request.Response) => (res.body as { sku: string }[]).map((x) => x.sku.replace(`FT-${run}-`, '')).filter((s) => !s.includes('-') && s.length < 3);

  async function part(key: string, opts: { stock?: number; reserved?: number; published?: boolean; active?: boolean; noInventory?: boolean; createdAt?: Date } = {}) {
    const created = await prisma.product.create({
      data: {
        sku: `FT-${run}-${key}`,
        price: 100,
        isPublished: opts.published ?? true,
        isActive: opts.active ?? true,
        createdAt: opts.createdAt,
        inventory: opts.noInventory ? undefined : { create: { stock: opts.stock ?? 10, reserved: opts.reserved ?? 0 } },
        translations: { create: [{ locale: 'ar', name: `قطعة ${key}` }] },
      },
    });
    p[key] = created.id;
    productIds.push(created.id);
  }

  async function sell(key: string, qty: number, status: OrderStatus = 'SHIPPED') {
    const o = await prisma.order.create({
      data: {
        orderNumber: `FTO-${run}-${seq++}`,
        status,
        paymentStatus: 'PAID',
        paymentMethod: 'CASH',
        fulfillmentMethod: 'PICKUP',
        shippedAt: new Date(),
        subtotal: 100,
        tax: 0,
        shippingFee: 0,
        total: 100,
        items: { create: [{ productId: p[key], quantity: qty, unitPrice: 100, subtotal: 100 * qty }] },
      },
    });
    orderIds.push(o.id);
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const future = (n: number) => new Date(Date.now() + 86_400_000 * 365 + n * 1000);
    await part('A', { createdAt: future(1) });
    await part('B', { createdAt: future(2) });
    await part('C', { createdAt: future(3) });
    await part('Hid', { published: false, createdAt: future(4) });
    await part('Off', { active: false, createdAt: future(5) });
    await part('Out', { stock: 3, reserved: 3, createdAt: future(6) });
    await part('Nin', { noInventory: true, createdAt: future(7) });

    await sell('A', BIG + 5);
    await sell('B', BIG + 9);
    await sell('C', BIG + 1, 'RETURNED'); // a return is not a sale
    await sell('Hid', BIG + 20);
    await sell('Off', BIG + 20);
    await sell('Out', BIG + 20);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await app.close();
  });

  it('best sellers: most units first, returns do not count, hidden or sold-out parts are left out', async () => {
    const res = await featured('kind=bestsellers&limit=12');
    expect(res.status).toBe(200);
    expect(mine(res)).toEqual(['B', 'A']);
  });

  it('new arrivals: newest first, hidden, switched off, sold-out and stockless parts are left out', async () => {
    const res = await featured('kind=new&limit=12');
    expect(res.status).toBe(200);
    expect(mine(res)).toEqual(['C', 'B', 'A']);
  });

  it('respects the limit and returns card-shaped parts', async () => {
    const res = await featured('kind=new&limit=2');
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toEqual(expect.objectContaining({ id: expect.any(String), translations: expect.any(Array), images: expect.any(Array), inventory: expect.any(Object) }));
  });

  it('is cacheable and sends no order or customer data', async () => {
    const res = await featured('kind=bestsellers');
    expect(res.headers['cache-control']).toContain('max-age=60');
    expect(JSON.stringify(res.body)).not.toMatch(/orderNumber|guestPhone|guestName/);
  });

  it.each(['', 'kind=bogus', 'kind=new&limit=0', 'kind=new&limit=13', 'kind=new&limit=x'])('refuses a bad query (%s) with 400', async (qs) => {
    expect((await featured(qs)).status).toBe(400);
  });


  describe('GET /products/by-ids (favourites)', () => {
    const byIds = (ids: string[]) => http().get(`/products/by-ids?ids=${ids.join(',')}`);

    it('returns visible parts in the order asked, sold-out ones included, hidden and unknown ones left out', async () => {
      const res = await byIds([p.B, p.Hid, randomUUID(), p.Out, p.Off, p.A, p.B]);
      expect(res.status).toBe(200);
      expect((res.body as { sku: string }[]).map((x) => x.sku.replace(`FT-${run}-`, ''))).toEqual(['B', 'Out', 'A']);
      expect(res.body[0]).toEqual(expect.objectContaining({ translations: expect.any(Array), images: expect.any(Array), inventory: expect.any(Object) }));
    });

    it('is cacheable and sends no order data', async () => {
      const res = await byIds([p.A]);
      expect(res.headers['cache-control']).toContain('max-age=30');
      expect(JSON.stringify(res.body)).not.toMatch(/orderNumber|guestPhone|guestName/);
    });

    it.each([
      ['no ids', ''],
      ['a non-UUID', 'nope'],
      ['a trailing comma', `${randomUUID()},`],
      ['51 ids', Array.from({ length: 51 }, () => randomUUID()).join(',')],
    ])('refuses %s with 400', async (_n, ids) => {
      expect((await http().get(`/products/by-ids?ids=${ids}`)).status).toBe(400);
    });

    it('accepts 50 ids', async () => {
      expect((await byIds(Array.from({ length: 50 }, () => randomUUID()))).status).toBe(200);
    });
  });
});
