import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Per-part low-stock level (default 2) and the "ignore" switch: what the admin parts list calls low. */
describe('Low stock settings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const email = `lowst-${run}@example.test`;
  const productIds: string[] = [];
  let createdRole = false;
  let token: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const authed = () => ({ Authorization: `Bearer ${token}` });
  const create = async (stock: number, extra: Record<string, unknown> = {}) => {
    const res = await http().post('/products').set(authed()).send({
      sku: `LS-${run}-${seq++}`, price: 10, stock, images: ['/images/x.png'],
      translations: [{ locale: 'ar', name: `قطعة ${run}` }], ...extra,
    });
    expect(res.status).toBe(201);
    productIds.push(res.body.id);
    return res.body.id as string;
  };
  const lowIds = async () => {
    const res = await http().get('/admin/products?lowStock=true&limit=100').set(authed());
    expect(res.status).toBe(200);
    return (res.body.items as { id: string }[]).map((i) => i.id);
  };
  const inv = (id: string) => prisma.inventory.findUnique({ where: { productId: id } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: RoleName.INVENTORY_MANAGER } });
    const role = existing ?? (await prisma.role.create({ data: { name: RoleName.INVENTORY_MANAGER } }));
    createdRole = !existing;
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    token = res.body.accessToken;
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    const u = await prisma.user.findUnique({ where: { email } });
    if (u) {
      await prisma.auditLog.deleteMany({ where: { userId: u.id } });
      await prisma.userRole.deleteMany({ where: { userId: u.id } });
      await prisma.customerProfile.deleteMany({ where: { userId: u.id } });
      await prisma.user.delete({ where: { id: u.id } });
    }
    if (createdRole) await prisma.role.deleteMany({ where: { name: RoleName.INVENTORY_MANAGER } });
    await app.close();
  });

  it('a new part warns at 2 by default and the level can be chosen when adding it', async () => {
    const a = await create(5);
    const b = await create(5, { lowStockThreshold: 8, lowStockIgnored: false });
    expect((await inv(a))?.lowStockThreshold).toBe(2);
    expect((await inv(b))?.lowStockThreshold).toBe(8);
    const ids = await lowIds();
    expect(ids).not.toContain(a);
    expect(ids).toContain(b);
  });

  it('the level and the ignore switch can be changed later', async () => {
    const id = await create(3);
    expect(await lowIds()).not.toContain(id);
    expect((await http().patch(`/products/${id}`).set(authed()).send({ lowStockThreshold: 4 })).status).toBe(200);
    expect(await lowIds()).toContain(id);
    expect((await http().patch(`/products/${id}`).set(authed()).send({ lowStockIgnored: true })).status).toBe(200);
    expect(await lowIds()).not.toContain(id);
  });

  it('an ignored part is listed only when it is completely out of stock', async () => {
    const empty = await create(0, { lowStockIgnored: true });
    const few = await create(1, { lowStockIgnored: true });
    const ids = await lowIds();
    expect(ids).toContain(empty);
    expect(ids).not.toContain(few);
  });

  it('refuses a negative or non-numeric level', async () => {
    const id = await create(1);
    for (const v of [-1, 'x', 1.5]) {
      expect((await http().patch(`/products/${id}`).set(authed()).send({ lowStockThreshold: v })).status).toBe(400);
    }
  });

  it('lowStock=out lists only sold-out parts and lowStock=low only the low ones', async () => {
    const out = await create(0);
    const low = await create(1, { lowStockThreshold: 3 });
    const fine = await create(50);
    const ids = async (v: string) => ((await http().get(`/admin/products?lowStock=${v}&limit=100`).set(authed())).body.items as { id: string }[]).map((i) => i.id);
    const o = await ids('out');
    expect(o).toContain(out); expect(o).not.toContain(low); expect(o).not.toContain(fine);
    const l = await ids('low');
    expect(l).toContain(low); expect(l).not.toContain(out); expect(l).not.toContain(fine);
    const ign = await create(1, { lowStockIgnored: true });
    const ii = await ids('ignored');
    expect(ii).toContain(ign); expect(ii).not.toContain(low); expect(ii).not.toContain(out);
    expect((await http().get('/admin/products?lowStock=bad').set(authed())).status).toBe(400);
  });
});