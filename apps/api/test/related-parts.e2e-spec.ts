import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** "Parts you may also need": what other customers bought together, then parts for the same vehicles in other categories. */
describe('Related parts (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const orderIds: string[] = [];
  const productIds: string[] = [];
  const categoryIds: string[] = [];
  const modelIds: string[] = [];
  let seq = 0;
  let catFilters: string;
  let catOils: string;
  let catBrakes: string;
  let modelM: string;
  let modelN: string;
  const p: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const related = (ids: string[], extra = '') => http().get(`/products/related?ids=${ids.join(',')}${extra}`);
  const skus = (res: request.Response) => (res.body as { sku: string }[]).map((x) => x.sku.replace(`RL-${run}-`, ''));

  async function part(
    key: string,
    opts: { category?: string; models?: string[]; stock?: number; reserved?: number; published?: boolean; active?: boolean } = {},
  ) {
    const created = await prisma.product.create({
      data: {
        sku: `RL-${run}-${key}`,
        price: 100,
        categoryId: opts.category,
        isPublished: opts.published ?? true,
        isActive: opts.active ?? true,
        inventory: { create: { stock: opts.stock ?? 10, reserved: opts.reserved ?? 0 } },
        translations: { create: [{ locale: 'ar', name: `قطعة ${key}` }] },
        compatibility: { create: (opts.models ?? []).map((modelId) => ({ modelId })) },
      },
    });
    p[key] = created.id;
    productIds.push(created.id);
  }

  async function order(keys: string[], opts: { payment?: PaymentStatus; status?: OrderStatus; qty?: number } = {}) {
    const o = await prisma.order.create({
      data: {
        orderNumber: `RLO-${run}-${seq++}`,
        status: opts.status ?? 'SHIPPED',
        paymentStatus: opts.payment ?? 'PAID',
        paymentMethod: 'CASH',
        fulfillmentMethod: 'PICKUP',
        subtotal: 100,
        tax: 0,
        shippingFee: 0,
        total: 100,
        items: { create: keys.map((k) => ({ productId: p[k], quantity: opts.qty ?? 1, unitPrice: 100, subtotal: 100 * (opts.qty ?? 1) })) },
      },
    });
    orderIds.push(o.id);
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const slug of ['filters', 'oils', 'brakes']) {
      const c = await prisma.productCategory.create({ data: { slug: `rl-${run}-${slug}` } });
      categoryIds.push(c.id);
      if (slug === 'filters') catFilters = c.id;
      if (slug === 'oils') catOils = c.id;
      if (slug === 'brakes') catBrakes = c.id;
    }
    for (const slug of ['m', 'n']) {
      const m = await prisma.vehicleModel.create({ data: { name: `RL ${slug} ${run}`, slug: `rl-${slug}-${run}` } });
      modelIds.push(m.id);
      if (slug === 'm') modelM = m.id;
      else modelN = m.id;
    }

    // A is the part being viewed (a filter for model M)
    await part('A', { category: catFilters, models: [modelM] });
    await part('B', { category: catOils, models: [modelM] }); // bought with A once
    await part('C', { category: catBrakes, models: [modelM] }); // bought with A twice
    await part('D', { category: catFilters, models: [modelM] }); // same category as A, fits M
    await part('E', { category: catOils, models: [modelN] }); // other vehicle
    await part('F', { category: catOils, models: [modelM], published: false });
    await part('G', { category: catOils, models: [modelM], stock: 0 });
    await part('H', { category: catOils, models: [modelM], active: false });
    await part('I', { category: catOils, models: [modelM], stock: 3, reserved: 3 }); // all of it is reserved

    await order(['A', 'C']);
    await order(['A', 'C', 'D']);
    await order(['A', 'B']);
    await order(['A', 'E'], { payment: 'PENDING', status: 'PENDING_PAYMENT' }); // not paid: does not count
    await order(['A', 'E'], { payment: 'CANCELLED', status: 'CANCELLED' });
    await order(['A', 'F', 'G', 'H', 'I']); // together with A, but nobody can buy them
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.productCategory.deleteMany({ where: { id: { in: categoryIds } } });
    await prisma.vehicleModel.deleteMany({ where: { id: { in: modelIds } } });
    await app.close();
  });

  it('puts first what other customers bought in the same paid order, most often first', async () => {
    const res = await related([p.A]);
    expect(res.status).toBe(200);
    const found = skus(res);
    expect(found[0]).toBe('C'); // bought with it twice
    expect(found.slice(1, 3).sort()).toEqual(['B', 'D']); // once each: their order between themselves is not defined
    expect(res.headers['cache-control']).toContain('max-age=60');
  });

  it('never returns the part itself, a part nobody can buy, or one that was only in an unpaid or cancelled order', async () => {
    const found = skus(await related([p.A]));
    for (const hidden of ['A', 'E', 'F', 'G', 'H', 'I']) expect(found).not.toContain(hidden);
  });

  it('returns the card data a shopper needs (Arabic name, price, stock, vehicles)', async () => {
    const res = await related([p.A], '&limit=1');
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ sku: `RL-${run}-C`, translations: [{ locale: 'ar', name: 'قطعة C' }] });
    expect(res.body[0].inventory).toMatchObject({ stock: 10 });
    expect(res.body[0].compatibility[0].model.id).toBe(modelM);
  });

  it('falls back to other categories that fit the same vehicles when nobody has bought it with anything yet', async () => {
    await part('N1', { category: catFilters, models: [modelM] }); // never ordered
    const res = await related([p.N1]);
    const found = skus(res);
    expect(found).toEqual(expect.arrayContaining(['B', 'C'])); // other categories, same vehicle
    expect(found).not.toContain('D'); // the same category as the part
    expect(found).not.toContain('E'); // a different vehicle
    for (const hidden of ['F', 'G', 'H', 'I', 'N1']) expect(found).not.toContain(hidden);
  });

  it('ranks the fallback by what sells best', async () => {
    await part('N2', { category: catFilters, models: [modelM] });
    expect(skus(await related([p.N2])).slice(0, 2)).toEqual(['C', 'B']); // C sold 2 units, B 1
  });

  it('for a cart, looks at every part in it and leaves out the ones already there', async () => {
    const res = await related([p.A, p.C]);
    const found = skus(res);
    expect(found).not.toContain('A');
    expect(found).not.toContain('C');
    expect(found).toEqual(expect.arrayContaining(['B', 'D']));
  });

  it('honours the limit and answers an empty list for an unknown part', async () => {
    expect(skus(await related([p.A], '&limit=2'))).toHaveLength(2);
    const unknown = await related([randomUUID()]);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual([]);
  });

  it.each([
    ['no ids', '/products/related'],
    ['a malformed id', '/products/related?ids=not-a-uuid'],
    ['an id list with a bad entry', `/products/related?ids=${randomUUID()},nope`],
    ['more than ten ids', `/products/related?ids=${Array.from({ length: 11 }, () => randomUUID()).join(',')}`],
    ['a limit above 8', `/products/related?ids=${randomUUID()}&limit=9`],
    ['a limit of 0', `/products/related?ids=${randomUUID()}&limit=0`],
    ['an unknown parameter', `/products/related?ids=${randomUUID()}&x=1`],
  ])('refuses %s', async (_label, path) => {
    expect((await http().get(path)).status).toBe(400);
  });

  it('does not take over /products/:id', async () => {
    expect((await http().get(`/products/${p.A}`)).status).toBe(200);
  });
});
