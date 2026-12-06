import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/**
 * The activity page's API: GET /audit-logs filters (Cairo days, kind, entity, staff member) and GET /audit-logs/facets.
 * Entries sit in February 2001 so nothing else in the database falls in the periods under test.
 */
describe('Audit log filters (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const entryIds: string[] = [];
  let adminToken: string;
  let managerToken: string;
  let customerToken: string;
  let adminId: string;
  let managerId: string;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const FEB = 'from=2001-02-01&to=2001-02-28';
  const list = (qs: string, token = adminToken) => http().get(`/audit-logs?limit=100&${qs}`).set(authed(token));
  const labels = (res: request.Response) => (res.body.items as { entityId: string }[]).map((e) => e.entityId).filter((id) => id?.startsWith(`L-${run}`)).sort();

  async function user(label: string, roleName?: RoleName) {
    const email = `au-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD, firstName: label, lastName: 'Tester' });
    if (roleName) {
      const existing = await prisma.role.findUnique({ where: { name: roleName } });
      const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
      if (!existing) createdRoles.push(roleName);
      await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    }
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }

  async function entry(label: string, at: string, data: { userId?: string; action: string; entityType: string; metadata?: object }) {
    const e = await prisma.auditLog.create({ data: { ...data, entityId: `L-${run}-${label}`, createdAt: new Date(at), metadata: data.metadata as never } });
    entryIds.push(e.id);
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const admin = await user('admin', 'ADMIN');
    const manager = await user('manager', 'ORDER_MANAGER');
    const customer = await user('customer');
    adminToken = admin.token; adminId = admin.id;
    managerToken = manager.token; managerId = manager.id;
    customerToken = customer.token;
    // Cairo is UTC+2 in February: 22:00 UTC is already the next Cairo day.
    await entry('a', '2001-02-09T21:59:00Z', { userId: managerId, action: 'PATCH /orders/:id/status', entityType: 'Orders', metadata: { outcome: 'ok', bodyFields: ['status'] } }); // Feb 9 23:59
    await entry('b', '2001-02-09T22:00:00Z', { userId: managerId, action: 'PATCH /orders/:id/status', entityType: 'Orders', metadata: { outcome: 'ok' } }); // Feb 10 00:00
    await entry('c', '2001-02-10T10:00:00Z', { userId: adminId, action: 'POST /products', entityType: 'Catalog', metadata: { outcome: 'ok' } });
    await entry('d', '2001-02-10T11:00:00Z', { userId: managerId, action: 'POST /products', entityType: 'Catalog', metadata: { outcome: 'denied', needed: ['ADMIN'] } });
    await entry('e', '2001-02-10T12:00:00Z', { userId: managerId, action: 'auth.login', entityType: 'Auth', metadata: { ip: '1.2.3.4' } });
    await entry('f', '2001-02-10T13:00:00Z', { action: 'auth.login_failed', entityType: 'Auth', metadata: { emailHash: 'abc' } });
    await entry('g', '2001-02-10T14:00:00Z', { userId: adminId, action: 'product.delete', entityType: 'Product', metadata: { snapshot: { sku: `AU-${run}` } } });
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { id: { in: entryIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('is for ADMIN and SUPER_ADMIN only', async () => {
    expect((await http().get('/audit-logs')).status).toBe(401);
    expect((await list(FEB, managerToken)).status).toBe(403);
    expect((await list(FEB, customerToken)).status).toBe(403);
    expect((await http().get('/audit-logs/facets').set(authed(managerToken))).status).toBe(403);
    expect((await http().get('/audit-logs/facets')).status).toBe(401);
    expect((await list(FEB)).status).toBe(200);
  });

  it('keeps one Cairo day from its first to its last minute', async () => {
    const res = await list('from=2001-02-10&to=2001-02-10');
    expect(labels(res)).toEqual([`L-${run}-b`, `L-${run}-c`, `L-${run}-d`, `L-${run}-e`, `L-${run}-f`, `L-${run}-g`]);
    expect(labels(await list('from=2001-02-09&to=2001-02-09'))).toEqual([`L-${run}-a`]);
  });

  it('filters by kind', async () => {
    expect(labels(await list(`${FEB}&kind=denied`))).toEqual([`L-${run}-d`]);
    expect(labels(await list(`${FEB}&kind=login`))).toEqual([`L-${run}-e`]);
    expect(labels(await list(`${FEB}&kind=login_failed`))).toEqual([`L-${run}-f`]);
    // changes = successful writes and the part deletion; refusals and sign-ins are not changes
    expect(labels(await list(`${FEB}&kind=changes`))).toEqual([`L-${run}-a`, `L-${run}-b`, `L-${run}-c`, `L-${run}-g`]);
  });

  it('filters by staff member and entity, and combines filters', async () => {
    expect(labels(await list(`${FEB}&userId=${adminId}`))).toEqual([`L-${run}-c`, `L-${run}-g`]);
    expect(labels(await list(`${FEB}&entityType=Orders`))).toEqual([`L-${run}-a`, `L-${run}-b`]);
    expect(labels(await list(`${FEB}&userId=${managerId}&kind=changes`))).toEqual([`L-${run}-a`, `L-${run}-b`]);
  });

  it('shows who did it without any password hash, newest first, and keeps the part snapshot', async () => {
    const res = await list(`${FEB}&userId=${adminId}`);
    const mine = (res.body.items as any[]).filter((e) => e.entityId?.startsWith(`L-${run}`));
    expect(mine.map((e) => e.entityId)).toEqual([`L-${run}-g`, `L-${run}-c`]);
    expect(mine[0].user).toEqual({ id: adminId, email: `au-${run}-admin@example.test`, firstName: 'admin', lastName: 'Tester' });
    expect(mine[0].metadata.snapshot.sku).toBe(`AU-${run}`);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
    const failed = (await list(`${FEB}&kind=login_failed`)).body.items.find((e: any) => e.entityId === `L-${run}-f`);
    expect(failed.user).toBeNull();
  });

  it('refuses bad dates, kinds and reversed ranges', async () => {
    for (const qs of ['from=yesterday', 'to=2001-02-30', 'from=2001-02-12&to=2001-02-10', 'kind=everything', 'userId=nope', 'from=2001-02-01&from=2001-02-02']) {
      expect((await list(qs)).status).toBe(400);
    }
  });

  it('offers the entity types and staff accounts that have entries', async () => {
    const res = await http().get('/audit-logs/facets').set(authed(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.entityTypes).toEqual(expect.arrayContaining(['Orders', 'Catalog', 'Auth', 'Product']));
    expect(res.body.users.map((u: any) => u.id)).toEqual(expect.arrayContaining([adminId, managerId]));
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
  });
});
