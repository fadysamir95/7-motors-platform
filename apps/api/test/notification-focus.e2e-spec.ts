import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** A notification opens its list narrowed to one record: `?id=` returns that record only, and nothing for an unknown one. */
describe('Lists narrowed to one record (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let createdRole = false;
  const email = `focus-${randomUUID().slice(0, 8)}@example.test`;
  const requestIds: string[] = [];

  const http = () => request(app.getHttpServer());
  const get = (path: string) => http().get(path).set({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const res = await http().post('/auth/register').send({ email, password: `pw-${randomUUID()}` });
    const existing = await prisma.role.findUnique({ where: { name: 'ADMIN' } });
    const role = existing ?? (await prisma.role.create({ data: { name: 'ADMIN' } }));
    createdRole = !existing;
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    token = res.body.accessToken;
    for (const businessName of ['focus one', 'focus two']) {
      requestIds.push((await prisma.wholesaleRequest.create({ data: { businessName, contactPerson: 'x', phone: '01012345678' } })).id);
    }
  });

  afterAll(async () => {
    await prisma.wholesaleRequest.deleteMany({ where: { id: { in: requestIds } } });
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    await prisma.auditLog.deleteMany({ where: { userId: user.id } });
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    await prisma.customerProfile.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
    if (createdRole) await prisma.role.deleteMany({ where: { name: 'ADMIN' } });
    await app.close();
  });

  it('returns only the request asked for', async () => {
    const res = await get(`/wholesale/requests?id=${requestIds[0]}`);
    expect(res.body.items.map((r: { id: string }) => r.id)).toEqual([requestIds[0]]);
    expect(res.body.total).toBe(1);
  });

  it.each(['/wholesale/requests', '/orders', '/marketplace/admin/listings'])('%s answers an unknown id with nothing, not with everything', async (path) => {
    for (const id of [randomUUID(), 'nonsense', '']) {
      const res = await get(`${path}?id=${id}`);
      expect([id, res.status, res.body.items]).toEqual([id, 200, []]);
    }
  });
});
