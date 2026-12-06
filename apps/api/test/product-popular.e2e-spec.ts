import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** `GET /products?sortBy=popular`: the parts of a vehicle ordered by units sold, never-sold parts last, newest first. */
describe('Products: most requested first (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const orderIds: string[] = [];
  const productIds: string[] = [];
  const p: Record<string, string> = {};
  let modelId: string;
  let otherModelId: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const popular = (qs = '&limit=50') => http().get(`/products?modelId=${modelId}&sortBy=popular${qs}`);
  const tags = (res: request.Response) => (res.body.items as { id: string }[]).map((i) => Object.keys(p).find((k) => p[k] === i.id));

  async function part(key: string, model: string, createdAt: Date) {
    const created = await prisma.product.create({
      data: {
        sku: `PP-${run}-${key}`,
        price: 100,
        createdAt,
        inventory: { create: { stock: 10, reserved: 0 } },
        translations: { create: [{ locale: 'ar', name: `قطعة ${key}` }] },
        compatibility: { create: [{ modelId: model }] },
      },
    });
    p[key] = created.id;
    productIds.push(created.id);
  }

  async function sell(key: string, qty: number, status: OrderStatus = 'SHIPPED') {
    const o = await prisma.order.create({
      data: {
        orderNumber: `PPO-${run}-${seq++}`, status, paymentStatus: 'PAID', paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', shippedAt: new Date(),
        subtotal: 100, tax: 0, shippingFee: 0, total: 100,
        items: { create: [{ productId: p[key], quantity: qty, unitPrice: 100, subtotal: 100 * qty }] },
      },
    });
    orderIds.push(o.id);
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { slug: `pp-${run}`, name: `Renault PP ${run}` } })).id;
    otherModelId = (await prisma.vehicleModel.create({ data: { slug: `pp2-${run}`, name: `Renault PP2 ${run}` } })).id;
    const at = (n: number) => new Date(Date.UTC(2026, 0, n));
    await part('low', modelId, at(1)); // sold 2
    await part('top', modelId, at(2)); // sold 7 + 1 (two orders)
    await part('mid', modelId, at(3)); // sold 5
    await part('returned', modelId, at(4)); // only a returned order
    await part('never1', modelId, at(5)); // never sold, older
    await part('never2', modelId, at(6)); // never sold, newer
    await part('elsewhere', otherModelId, at(7)); // another vehicle, sold a lot
    await sell('low', 2);
    await sell('top', 7);
    await sell('top', 1);
    await sell('mid', 5);
    await sell('returned', 50, 'RETURNED');
    await sell('elsewhere', 99);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.vehicleModel.deleteMany({ where: { id: { in: [modelId, otherModelId] } } });
    await app.close();
  });

  it('orders the vehicle\'s parts by units sold; never-sold parts follow, newest first; returns and other vehicles do not count', async () => {
    const res = await popular();
    expect(res.status).toBe(200);
    expect(tags(res)).toEqual(['top', 'mid', 'low', 'never2', 'never1', 'returned']);
  });

  it('reports the units sold on each part (0 when never sold)', async () => {
    const items = (await popular()).body.items as { id: string; soldUnits: number }[];
    const units = (key: string) => items.find((i) => i.id === p[key])?.soldUnits;
    expect(units('top')).toBe(8);
    expect(units('mid')).toBe(5);
    expect(units('returned')).toBe(0);
    expect(units('never1')).toBe(0);
  });

  it('pages in the same order and gives the right total', async () => {
    const first = await popular('&page=1&limit=2');
    const second = await popular('&page=2&limit=2');
    expect(first.body.total).toBe(6);
    expect(tags(first)).toEqual(['top', 'mid']);
    expect(tags(second)).toEqual(['low', 'never2']);
  });

  it('keeps the other sort orders as they were, and refuses an unknown one', async () => {
    const byPrice = await http().get(`/products?modelId=${modelId}&sortBy=price&sortOrder=asc&limit=50`);
    expect(byPrice.status).toBe(200);
    expect(JSON.stringify(byPrice.body.items)).not.toContain('soldUnits');
    expect((await http().get(`/products?modelId=${modelId}&sortBy=bogus`)).status).toBe(400);
  });
});
