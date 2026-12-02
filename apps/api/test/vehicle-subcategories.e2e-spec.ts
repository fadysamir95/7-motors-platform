import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { versionExtras } from './vehicle-helper';

/** Vehicle subcategories: a model can sit under one top-level model (Megane > Megane 3), managed by staff, never looping. */
describe('Vehicle subcategories (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  let roleCreated = false;
  let adminToken: string;
  let customerToken: string;
  const ids: string[] = [];

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const make = async (slug: string, extra: Record<string, unknown> = {}) => {
    const res = await http().post('/vehicles').set(authed(adminToken)).send({ slug: `vs-${run}-${slug}`, name: `VS ${slug} ${run}`, ...(await versionExtras(app.getHttpServer(), adminToken)), ...extra });
    if (res.body.id) ids.push(res.body.id);
    return res;
  };

  async function register(label: string) {
    const email = `vs-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    expect(res.status).toBe(201);
    return { userId: res.body.user.id as string, token: res.body.accessToken as string };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const existing = await prisma.role.findUnique({ where: { name: 'ADMIN' } });
    const role = existing ?? (await prisma.role.create({ data: { name: 'ADMIN' } }));
    roleCreated = !existing;
    const a = await register('admin');
    await prisma.userRole.create({ data: { userId: a.userId, roleId: role.id } });
    adminToken = a.token;
    customerToken = (await register('customer')).token;
  });

  afterAll(async () => {
    // children first: the parent link is RESTRICT
    await prisma.vehicleModel.deleteMany({ where: { id: { in: ids }, parentId: { not: null } } });
    await prisma.vehicleModel.deleteMany({ where: { id: { in: ids } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const uids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: uids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: uids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: uids } } });
    await prisma.user.deleteMany({ where: { id: { in: uids } } });
    if (roleCreated) await prisma.role.deleteMany({ where: { name: 'ADMIN' } });
    await app.close();
  });

  it('staff create a model under a top-level model; customers cannot', async () => {
    const parent = await make('parent');
    expect(parent.status).toBe(201);
    const child = await make('child', { parentId: parent.body.id });
    expect(child.status).toBe(201);
    expect(child.body.parentId).toBe(parent.body.id);
    const denied = await http().post('/vehicles').set(authed(customerToken)).send({ slug: `vs-${run}-x`, name: 'X', yearFrom: 2010, images: [], parentId: parent.body.id });
    expect(denied.status).toBe(403);
  });

  it('the public detail lists the active subcategories in order, and the list reports childCount', async () => {
    const parent = (await make('p2')).body;
    const c2 = (await make('c2', { parentId: parent.id, sortOrder: 2 })).body;
    const c1 = (await make('c1', { parentId: parent.id, sortOrder: 1 })).body;
    const hidden = (await make('c3', { parentId: parent.id, isActive: false })).body;
    const detail = (await http().get(`/vehicles/${parent.id}`)).body;
    expect(detail.children.map((c: { id: string }) => c.id)).toEqual([c1.id, c2.id]);
    expect(detail.children.some((c: { id: string }) => c.id === hidden.id)).toBe(false);
    const child = (await http().get(`/vehicles/${c1.id}`)).body;
    expect(child.parent).toMatchObject({ id: parent.id });
    expect(child.children).toEqual([]);

    const top = (await http().get('/vehicles?active=true&topLevel=true')).body as { id: string; childCount: number }[];
    expect(top.find((m) => m.id === parent.id)?.childCount).toBe(2);
    expect(top.some((m) => m.id === c1.id)).toBe(false); // subcategories are not top-level
    const flat = (await http().get('/vehicles?active=true')).body as { id: string }[];
    expect(flat.some((m) => m.id === c1.id)).toBe(true); // forms that need every model still get them
  });

  it('keeps the tree one level deep and loop-free', async () => {
    const a = (await make('a')).body;
    const b = (await make('b', { parentId: a.id })).body;
    const patch = (id: string, body: Record<string, unknown>) => http().patch(`/vehicles/${id}`).set(authed(adminToken)).send(body);
    expect((await patch(a.id, { parentId: a.id })).status).toBe(400); // itself
    expect((await patch(a.id, { parentId: b.id })).status).toBe(400); // a has a child: would loop
    expect((await make('deep', { parentId: b.id })).status).toBe(400); // under a subcategory
    expect((await make('ghost', { parentId: randomUUID() })).status).toBe(400); // unknown parent
    expect((await make('bad', { parentId: 'not-a-uuid' })).status).toBe(400);
  });

  it('moves a model under a parent and back out again', async () => {
    const parent = (await make('mv-p')).body;
    const m = (await make('mv-m')).body;
    const patch = (body: Record<string, unknown>) => http().patch(`/vehicles/${m.id}`).set(authed(adminToken)).send(body);
    expect((await patch({ parentId: parent.id })).body.parentId).toBe(parent.id);
    expect((await patch({ parentId: null })).body.parentId).toBeNull();
    expect((await patch({ name: 'Renamed' })).status).toBe(200); // an unrelated edit leaves the parent alone
  });

  it('refuses to delete a model that has subcategories, then allows it once they are gone', async () => {
    const parent = (await make('del-p')).body;
    const child = (await make('del-c', { parentId: parent.id })).body;
    const del = (id: string) => http().delete(`/vehicles/${id}`).set(authed(adminToken));
    expect((await del(parent.id)).status).toBe(409);
    expect((await del(child.id)).status).toBe(200);
    expect((await del(parent.id)).status).toBe(200);
  });

  it('a part can be assigned to a subcategory like to any model', async () => {
    const parent = (await make('cp-p')).body;
    const child = (await make('cp-c', { parentId: parent.id })).body;
    const part = await prisma.product.create({ data: { sku: `VS-${run}-part`, price: 10, isActive: true, isPublished: true, compatibility: { create: { modelId: child.id } } } });
    try {
      const res = await http().get(`/products?modelId=${child.id}`);
      expect(res.body.items.map((p: { id: string }) => p.id)).toContain(part.id);
    } finally {
      await prisma.product.delete({ where: { id: part.id } });
    }
  });
});
