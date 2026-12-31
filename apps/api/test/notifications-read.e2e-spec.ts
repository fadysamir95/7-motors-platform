import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { NotificationType, RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Each role sees the alerts of its own work, and "mark all as read" touches only those. */
describe('Notifications by role and mark all as read (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const tokens: Record<string, string> = {};
  const ids: Partial<Record<NotificationType, string>> = {};

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  async function user(label: string, roleName?: RoleName) {
    const email = `ntf-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    if (roleName) {
      const existing = await prisma.role.findUnique({ where: { name: roleName } });
      const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
      if (!existing) createdRoles.push(roleName);
      await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    }
    return res.body.accessToken as string;
  }
  const readFlags = async () => Object.fromEntries((await prisma.notification.findMany({ where: { id: { in: Object.values(ids) as string[] } } })).map((n) => [n.type, n.isRead]));
  const mine = async (token: string) => (await http().get('/notifications').set(authed(token))).body.filter((n: { title: string }) => n.title === run).map((n: { type: string }) => n.type).sort();

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    tokens.admin = await user('admin', 'ADMIN');
    tokens.orders = await user('orders', 'ORDER_MANAGER');
    tokens.service = await user('service', 'SERVICE_MANAGER');
    tokens.customer = await user('customer');
    for (const type of ['ORDER_CREATED', 'BOOKING_CREATED'] as const) {
      ids[type] = (await prisma.notification.create({ data: { type, title: run, body: 'x', userId: null } })).id;
    }
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { title: run } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('shows each role the alerts of its own work, and administrators all of them', async () => {
    expect(await mine(tokens.admin)).toEqual(['BOOKING_CREATED', 'ORDER_CREATED']);
    expect(await mine(tokens.orders)).toEqual(['ORDER_CREATED']);
    expect(await mine(tokens.service)).toEqual(['BOOKING_CREATED']);
    expect((await http().patch(`/notifications/${ids.BOOKING_CREATED}/read`).set(authed(tokens.orders))).status).toBe(404);
  });

  it('marks only what the caller can see', async () => {
    expect((await http().patch('/notifications/read-all')).status).toBe(401);
    expect((await http().patch('/notifications/read-all').set(authed(tokens.customer))).body).toEqual({ updated: 0 });
    expect(await readFlags()).toEqual({ ORDER_CREATED: false, BOOKING_CREATED: false });
    expect((await http().patch('/notifications/read-all').set(authed(tokens.orders))).status).toBe(200);
    expect(await readFlags()).toEqual({ ORDER_CREATED: true, BOOKING_CREATED: false });
    await http().patch('/notifications/read-all').set(authed(tokens.admin));
    expect(await readFlags()).toEqual({ ORDER_CREATED: true, BOOKING_CREATED: true });
    expect(Number((await http().get('/notifications/unread-count').set(authed(tokens.admin))).text)).toBe(0);
  });
});
