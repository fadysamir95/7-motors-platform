import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** A part can be linked to engine versions of a vehicle (Megane IV style) and found by model, engine and year. */
describe('Parts: engine compatibility (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const thisYear = new Date().getFullYear();
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const engineTypeIds: string[] = [];
  let token: string;
  let seq = 0;
  let engineModel: string;
  let otherModel: string;
  let plainModel: string;
  const v: Record<'e1200' | 'e1300' | 'e1600' | 'other' | 'noYears', string> = { e1200: '', e1300: '', e1600: '', other: '', noYears: '' };

  const http = () => request(app.getHttpServer());
  const create = (compatibility: unknown) =>
    http()
      .post('/products')
      .set({ Authorization: `Bearer ${token}` })
      .send({ sku: `PE-${run}-${seq++}`, price: 100, stock: 5, images: ['/uploads/parts/x.png'], translations: [{ locale: 'ar', name: `قطعة محرك ${run}` }], compatibility });
  const make = async (compatibility: unknown) => {
    const res = await create(compatibility);
    expect(res.status).toBe(201);
    productIds.push(res.body.id);
    return res.body.id as string;
  };
  const find = async (qs: string) => ((await http().get(`/products?limit=100&${qs}`)).body.items as { id: string }[]).map((p) => p.id);

  async function variant(modelId: string, label: string, gen?: [number, number | null]) {
    const et = await prisma.engineType.create({ data: { name: `${label} ${run}`, capacity: label } });
    engineTypeIds.push(et.id);
    const generationId = gen ? (await prisma.vehicleGeneration.create({ data: { modelId, name: `${label} ${run}`, startYear: gen[0], endYear: gen[1] } })).id : null;
    return (await prisma.vehicleVariant.create({ data: { modelId, engineTypeId: et.id, generationId } })).id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const email = `pe-${run}@example.test`;
    emails.push(email);
    const reg = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: 'ADMIN' } });
    const role = existing ?? (await prisma.role.create({ data: { name: 'ADMIN' } }));
    if (!existing) createdRoles.push('ADMIN');
    await prisma.userRole.create({ data: { userId: reg.body.user.id, roleId: role.id } });
    token = reg.body.accessToken;

    engineModel = (await prisma.vehicleModel.create({ data: { slug: `pe-e-${run}`, name: `PE engine ${run}` } })).id;
    otherModel = (await prisma.vehicleModel.create({ data: { slug: `pe-o-${run}`, name: `PE other ${run}` } })).id;
    plainModel = (await prisma.vehicleModel.create({ data: { slug: `pe-p-${run}`, name: `PE plain ${run}` } })).id;
    v.e1200 = await variant(engineModel, '1200', [2017, 2020]);
    v.e1600 = await variant(engineModel, '1600', [2017, null]);
    v.e1300 = await variant(engineModel, '1300', [2021, null]);
    v.noYears = await variant(engineModel, '999');
    v.other = await variant(otherModel, '1500', [2015, 2018]);
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.vehicleModel.deleteMany({ where: { id: { in: [engineModel, otherModel, plainModel] } } });
    await prisma.engineType.deleteMany({ where: { id: { in: engineTypeIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('stores the years of each chosen engine (present = this year), ignoring typed years', async () => {
    const id = await make([{ modelId: engineModel, years: [1999], variantIds: [v.e1200, v.e1300] }]);
    const rows = await prisma.productCompatibilityYear.findMany({ where: { compatibility: { productId: id } } });
    const years = (variantId: string) => rows.filter((r) => r.variantId === variantId).map((r) => r.year).sort();
    expect(years(v.e1200)).toEqual([2017, 2018, 2019, 2020]);
    expect(years(v.e1300)).toEqual(Array.from({ length: thisYear - 2021 + 1 }, (_, i) => 2021 + i));
    expect(rows.some((r) => r.year === 1999)).toBe(false);
  });

  it('is found by model and by each linked engine only, and the year must belong to that engine', async () => {
    const id = await make([{ modelId: engineModel, years: [], variantIds: [v.e1200] }]);
    expect(await find(`modelId=${engineModel}`)).toContain(id);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1200}`)).toContain(id);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1600}`)).not.toContain(id);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1200}&year=2019`)).toContain(id);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1200}&year=2021`)).not.toContain(id);
  });

  it('shows a part for every vehicle it was linked to, engine or plain', async () => {
    const id = await make([
      { modelId: engineModel, years: [], variantIds: [v.e1600] },
      { modelId: plainModel, years: [2012, 2013] },
    ]);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1600}`)).toContain(id);
    expect(await find(`modelId=${plainModel}&year=2013`)).toContain(id);
    expect(await find(`modelId=${otherModel}`)).not.toContain(id);
  });

  it('replaces the engines when the part is edited', async () => {
    const id = await make([{ modelId: engineModel, years: [], variantIds: [v.e1200] }]);
    const res = await http().patch(`/products/${id}`).set({ Authorization: `Bearer ${token}` }).send({ compatibility: [{ modelId: engineModel, years: [], variantIds: [v.e1300] }] });
    expect(res.status).toBe(200);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1200}`)).not.toContain(id);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1300}`)).toContain(id);
  });

  it('gives an engine without production years the years typed for the row', async () => {
    const id = await make([{ modelId: engineModel, years: [2015, 2016], variantIds: [v.noYears] }]);
    expect(await find(`modelId=${engineModel}&variantId=${v.noYears}&year=2016`)).toContain(id);
    expect(await find(`modelId=${engineModel}&variantId=${v.noYears}&year=2020`)).not.toContain(id);
    expect(await find(`modelId=${engineModel}&variantId=${v.e1200}`)).not.toContain(id);
  });

  it.each([
    ['an engine of another vehicle', () => [{ modelId: engineModel, years: [], variantIds: [v.other] }]],
    ['the same engine twice', () => [{ modelId: engineModel, years: [], variantIds: [v.e1200, v.e1200] }]],
    ['an unknown engine id', () => [{ modelId: engineModel, years: [], variantIds: [randomUUID()] }]],
    ['an engine id that is not a UUID', () => [{ modelId: engineModel, years: [], variantIds: ['nope'] }]],
  ])('refuses %s with 400', async (_name, body) => {
    expect((await create(body())).status).toBe(400);
  });

  it('refuses a variantId in the public query that is not a UUID', async () => {
    expect((await http().get('/products?variantId=nope')).status).toBe(400);
  });
});
