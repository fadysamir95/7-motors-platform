import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Part search: words in any order, part numbers however they are typed, Arabic spelling variants, best match first. */
describe('Part search (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  let staffToken: string;
  // An OEM number no other test uses, written with spaces: 77XX XXX XXX
  const digits = `77${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const spaced = `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  const dashed = spaced.replace(/ /g, '-');
  const arabicDigits = digits.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  let ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const names = (res: request.Response) => (res.body.items as { id: string }[]).map((p) => Object.keys(ids).find((k) => ids[k] === p.id) ?? p.id);
  const search = async (text: string, extra = '') => names(await http().get(`/products?search=${encodeURIComponent(text)}${extra}`));

  async function make(key: string, data: { sku?: string; oem?: string | null; part?: string | null; ar?: string; en?: string; price?: number; published?: boolean }) {
    const translations = [
      ...(data.ar ? [{ locale: 'ar' as const, name: data.ar }] : []),
      ...(data.en ? [{ locale: 'en' as const, name: data.en }] : []),
    ];
    const p = await prisma.product.create({
      data: {
        sku: data.sku ?? `SR-${run}-${key}`,
        oemReference: data.oem ?? undefined,
        partCode: data.part ?? undefined,
        price: data.price ?? 100,
        isPublished: data.published ?? true,
        inventory: { create: { stock: 10 } },
        translations: { create: translations },
      },
    });
    ids[key] = p.id;
    productIds.push(p.id);
  }

  async function user(label: string, roleName: RoleName) {
    const email = `srch-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: roleName } });
    const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
    if (!existing) createdRoles.push(roleName);
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staffToken = await user('staff', 'INVENTORY_MANAGER');
    ids = {};
    await make('filter', { ar: `فلتر الزيت لوجان ${run}`, en: `Oil filter Logan ${run}`, oem: spaced });
    await make('battery', { ar: `بطارية سيارة ${run}`, en: `Car battery ${run}` });
    await make('pads', { ar: `طقم تيل فرامل أمامي ${run}`, en: `Front brake pads ${run}`, price: 300 });
    await make('codeInside', { ar: `طقم صيانة ${digits} كامل ${run}`, en: `Service kit ${digits} complete ${run}` });
    await make('codeLonger', { ar: `قطعة ${run}`, en: `Part ${run}`, oem: `${digits}99` });
    await make('hidden', { ar: `فلتر مخفي ${run}`, en: `Hidden filter ${run}`, published: false });
    await make('cheap', { ar: `ممسحة رخيصة ${run}`, en: `Cheap wiper ${run}`, price: 20, part: `WIPE-${run}-A` });
    await make('dear', { ar: `ممسحة غالية ${run}`, en: `Dear wiper ${run}`, price: 900, part: `WIPE-${run}-B` });
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const uids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: uids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: uids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: uids } } });
    await prisma.user.deleteMany({ where: { id: { in: uids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('finds a part whatever the order of the words', async () => {
    expect(await search(`${run} oil filter`)).toEqual(['filter']);
    expect(await search(`filter oil ${run}`)).toEqual(['filter']);
    expect(await search(`${run} لوجان فلتر`)).toEqual(['filter']);
    expect(await search(`الزيت ${run}`)).toEqual(['filter']);
  });

  it('needs every word to match, so an extra unknown word finds nothing', async () => {
    expect(await search(`${run} oil nonexistentword`)).toEqual([]);
    expect(await search(`${run} oil logan`)).toEqual(['filter']);
  });

  it('finds a part number however it is written', async () => {
    for (const typed of [digits, spaced, dashed, `${digits.slice(0, 4)}  ${digits.slice(4)}`, arabicDigits]) {
      const found = await search(typed);
      expect([typed, found.includes('filter')]).toEqual([typed, true]);
    }
  });

  it('ranks an exact part number first, then a number that contains it, then a name', async () => {
    expect(await search(digits)).toEqual(['filter', 'codeLonger', 'codeInside']);
    expect(await search(spaced)).toEqual(['filter', 'codeLonger', 'codeInside']);
  });

  it('ignores Arabic spelling variants and diacritics', async () => {
    expect(await search(`بطاريه ${run}`)).toEqual(['battery']); // ة / ه
    expect(await search(`امامي ${run}`)).toEqual(['pads']); // أ / ا
    expect(await search(`إمامي ${run}`)).toEqual(['pads']);
    expect(await search(`الزِّيت ${run}`)).toEqual(['filter']); // diacritics
  });

  it('is not case sensitive and also searches the SKU and part code', async () => {
    expect(await search(`OIL FILTER ${run.toUpperCase()}`)).toEqual(['filter']);
    expect(await search(`sr-${run}-battery`)).toEqual(['battery']);
    expect(await search(`wipe${run}a`)).toEqual(['cheap']); // the part code, typed without its dashes
    expect(await search(`WIPE-${run}-B`)).toContain('dear');
  });

  it('hides unpublished parts from shoppers but not from staff', async () => {
    expect(await search(`hidden ${run}`)).toEqual([]);
    const staff = await http().get(`/admin/products?search=${encodeURIComponent(`hidden ${run}`)}`).set(authed(staffToken));
    expect(staff.status).toBe(200);
    expect(names(staff)).toEqual(['hidden']);
  });

  it('keeps an explicit sort order instead of the ranking', async () => {
    expect(await search(`wiper ${run}`, '&sortBy=price&sortOrder=asc')).toEqual(['cheap', 'dear']);
    expect(await search(`wiper ${run}`, '&sortBy=price&sortOrder=desc')).toEqual(['dear', 'cheap']);
  });

  it('pages through ranked results and counts them all', async () => {
    const first = await http().get(`/products?search=${digits}&limit=2&page=1`);
    const second = await http().get(`/products?search=${digits}&limit=2&page=2`);
    expect(first.body.total).toBe(3);
    expect(first.body.totalPages).toBe(2);
    expect([...names(first), ...names(second)]).toEqual(['filter', 'codeLonger', 'codeInside']);
  });

  it('combines a search with the other filters', async () => {
    expect(await search(digits, '&minPrice=150')).toEqual([]);
    expect(await search(`front ${run}`, '&minPrice=150')).toEqual(['pads']);
    expect(await search(`front ${run}`, '&maxPrice=150')).toEqual([]);
  });

  it('searches the admin list the same way', async () => {
    const res = await http().get(`/admin/products?search=${encodeURIComponent(`${dashed}`)}`).set(authed(staffToken));
    expect(names(res)).toEqual(['filter', 'codeLonger', 'codeInside']);
  });

  it('copes with odd text: wildcards, quotes, punctuation only, and a very long search', async () => {
    for (const text of ["%", "_", "'; DROP TABLE \"Product\"; --", '---', '   ', '%_%', 'a'.repeat(100), 'one two three four five six seven eight nine']) {
      const res = await http().get(`/products?search=${encodeURIComponent(text)}`);
      expect([text, res.status]).toEqual([text, 200]);
    }
    // A wildcard is only punctuation: it changes nothing, and it cannot widen a search.
    const plain = (await search(run)).sort();
    expect(plain).toHaveLength(7); // everything tagged with this run except the unpublished part
    expect((await search(`% ${run}`)).sort()).toEqual(plain);
    expect((await search(`_ ${run} %`)).sort()).toEqual(plain);
    expect(await prisma.product.count({ where: { id: { in: productIds } } })).toBe(productIds.length);
  });

  it('also searches the brand and the vehicles a part fits', async () => {
    const brand = `Valeo${run}`;
    await prisma.product.update({ where: { id: ids.pads }, data: { brand } });
    expect(await search(brand.toLowerCase())).toEqual(['pads']);
    expect(await search(`${run} ${brand} brake`)).toEqual(['pads']);
    const model = await prisma.vehicleModel.create({ data: { slug: `ps-${run}`, name: `Renault Zorbax${run}` } });
    try {
      await prisma.productVehicleCompatibility.create({ data: { productId: ids.battery, modelId: model.id } });
      expect(await search(`zorbax${run}`)).toEqual(['battery']);
      expect(await search(`${run} battery zorbax${run}`)).toEqual(['battery']);
      expect(await search(`${run} brake zorbax${run}`)).toEqual([]);
    } finally {
      await prisma.productVehicleCompatibility.deleteMany({ where: { modelId: model.id } });
      await prisma.vehicleModel.delete({ where: { id: model.id } });
    }
  });
});
