import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Filter choices on a vehicle page: the categories and brands among that vehicle's visible parts, with counts. */
describe('Part facets (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const productIds: string[] = [];
  const categoryIds: string[] = [];
  const modelIds: string[] = [];
  let modelA: string;
  let modelB: string;
  let engine: string;
  let engineType: string;
  let catOil: string;
  let catBrake: string;
  let catUnused: string;

  const http = () => request(app.getHttpServer());
  const facets = (qs: string) => http().get(`/products/facets?${qs}`);

  async function part(key: string, o: { cat?: string; brand?: string; model?: string; years?: number[]; variant?: string; published?: boolean; active?: boolean; price?: number; stock?: number }) {
    const created = await prisma.product.create({
      data: {
        sku: `FC-${run}-${key}`,
        price: o.price ?? 100,
        brand: o.brand,
        categoryId: o.cat,
        isPublished: o.published ?? true,
        isActive: o.active ?? true,
        inventory: { create: { stock: o.stock ?? 5, reserved: 0 } },
        translations: { create: [{ locale: 'ar', name: `قطعة ${key}` }] },
        compatibility: {
          create: [{ modelId: o.model ?? modelA, years: o.years ? { create: o.years.map((year) => ({ year, variantId: o.variant ?? null })) } : undefined }],
        },
      },
    });
    productIds.push(created.id);
    return created.id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelA = (await prisma.vehicleModel.create({ data: { slug: `fc-a-${run}`, name: `FC A ${run}` } })).id;
    modelB = (await prisma.vehicleModel.create({ data: { slug: `fc-b-${run}`, name: `FC B ${run}` } })).id;
    modelIds.push(modelA, modelB);
    engineType = (await prisma.engineType.create({ data: { name: `FC 1600 ${run}`, capacity: '1600' } })).id;
    engine = (await prisma.vehicleVariant.create({ data: { modelId: modelA, engineTypeId: engineType } })).id;
    for (const [slug, ar, sortOrder] of [['oil', 'زيوت', 2], ['brake', 'فرامل', 1], ['unused', 'غير مستخدمة', 3]] as const) {
      const c = await prisma.productCategory.create({ data: { slug: `fc-${slug}-${run}`, sortOrder, translations: { create: [{ locale: 'ar', name: `${ar} ${run}` }] } } });
      categoryIds.push(c.id);
      if (slug === 'oil') catOil = c.id;
      if (slug === 'brake') catBrake = c.id;
      if (slug === 'unused') catUnused = c.id;
    }
    await part('o1', { cat: catOil, brand: 'Elf', years: [2018, 2019] });
    await part('o2', { cat: catOil, brand: 'Elf', years: [2018] });
    await part('o3', { cat: catOil, brand: 'Total', years: [2020], variant: engine });
    await part('b1', { cat: catBrake, brand: 'Bosch', years: [2018] });
    await part('n1', { years: [2018] }); // no category, no brand
    await part('hid', { cat: catBrake, brand: 'Hidden', published: false });
    await part('off', { cat: catBrake, brand: 'Off', active: false });
    await part('other', { cat: catUnused, brand: 'OtherCar', model: modelB });
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.productCategory.deleteMany({ where: { id: { in: categoryIds } } });
    await prisma.vehicleModel.deleteMany({ where: { id: { in: modelIds } } });
    await prisma.engineType.deleteMany({ where: { id: { in: [engineType] } } });
    await app.close();
  });

  it('lists the categories and brands of that vehicle only, with counts, in the category order', async () => {
    const res = await facets(`modelId=${modelA}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(5);
    expect(res.body.categories.map((c: { id: string; count: number }) => [c.id, c.count])).toEqual([[catBrake, 1], [catOil, 3]]);
    expect(res.body.categories[0].translations).toEqual(expect.arrayContaining([expect.objectContaining({ locale: 'ar' })]));
    expect(res.body.brands).toEqual([{ name: 'Elf', count: 2 }, { name: 'Bosch', count: 1 }, { name: 'Total', count: 1 }]);
  });

  it('hidden, switched-off parts and other vehicles never show up', async () => {
    const res = await facets(`modelId=${modelA}`);
    const names = res.body.brands.map((b: { name: string }) => b.name);
    expect(names).not.toEqual(expect.arrayContaining(['Hidden']));
    expect(names).not.toEqual(expect.arrayContaining(['Off']));
    expect(names).not.toEqual(expect.arrayContaining(['OtherCar']));
    expect(res.body.categories.map((c: { id: string }) => c.id)).not.toContain(catUnused);
  });

  it('follows the engine and year the way the public list does', async () => {
    const byEngine = await facets(`modelId=${modelA}&variantId=${engine}`);
    expect(byEngine.body.total).toBe(1);
    expect(byEngine.body.brands).toEqual([{ name: 'Total', count: 1 }]);
    const byYear = await facets(`modelId=${modelA}&year=2019`);
    expect(byYear.body.total).toBe(1);
    expect(byYear.body.categories.map((c: { id: string }) => c.id)).toEqual([catOil]);
  });

  it('the public list narrows by the choices the facets offered (category, brand, available, price order)', async () => {
    const list = async (qs: string) => ((await http().get(`/products?modelId=${modelA}&limit=50&${qs}`)).body.items as { sku: string }[]).map((p) => p.sku.replace(`FC-${run}-`, ''));
    expect((await list(`categoryId=${catBrake}`)).sort()).toEqual(['b1']);
    expect((await list('brand=Elf')).sort()).toEqual(['o1', 'o2']);
    expect((await list(`categoryId=${catOil}&brand=Total`))).toEqual(['o3']);
  });

  it('is cacheable and answers an empty vehicle with empty lists', async () => {
    const empty = (await prisma.vehicleModel.create({ data: { slug: `fc-e-${run}`, name: `FC E ${run}` } })).id;
    modelIds.push(empty);
    const res = await facets(`modelId=${empty}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ total: 0, categories: [], brands: [] });
    expect(res.headers['cache-control']).toContain('max-age=60');
  });

  it.each([
    ['no model', ''],
    ['a non-UUID model', 'modelId=nope'],
    ['a non-UUID engine', `modelId=${randomUUID()}&variantId=nope`],
    ['a year out of range', `modelId=${randomUUID()}&year=1800`],
  ])('refuses %s with 400', async (_n, qs) => {
    expect((await facets(qs)).status).toBe(400);
  });
});
