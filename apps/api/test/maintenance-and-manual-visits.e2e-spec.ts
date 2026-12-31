import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { DONE_TEMPLATE_KEY, DEFAULT_DONE_TEMPLATE } from '../src/bookings/done-template';
import { CONTRACT_TEMPLATE_KEY, DEFAULT_CONTRACT_TEMPLATE } from '../src/wholesale/contract-template';
import { nowInBookingZone } from '../src/bookings/booking-time';
import { createTestApp } from './create-test-app';

/** Maintenance-contract requests, the two new editable WhatsApp texts and visits recorded by staff. */
describe('Maintenance contracts and staff-recorded visits (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const NAME = `MC-${run}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const tokens: Record<string, string> = {};
  const backups: { key: string; value: unknown }[] = [];

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  async function user(label: string, roleName?: RoleName) {
    const email = `mc-${run}-${label}@example.test`;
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

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    for (const key of [DONE_TEMPLATE_KEY, CONTRACT_TEMPLATE_KEY]) {
      const row = await prisma.systemSetting.findUnique({ where: { key } });
      if (row) backups.push({ key, value: row.value });
      await prisma.systemSetting.deleteMany({ where: { key } });
    }
    tokens.admin = await user('admin', 'ADMIN');
    tokens.service = await user('service', 'SERVICE_MANAGER');
    tokens.wholesale = await user('wholesale', 'WHOLESALE_MANAGER');
    tokens.customer = await user('customer');
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { fullName: { startsWith: NAME } } });
    await prisma.wholesaleRequest.deleteMany({ where: { businessName: { startsWith: NAME } } });
    for (const key of [DONE_TEMPLATE_KEY, CONTRACT_TEMPLATE_KEY]) await prisma.systemSetting.deleteMany({ where: { key } });
    for (const b of backups) await prisma.systemSetting.create({ data: { key: b.key, value: b.value as string } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  const contract = (extra: Record<string, unknown> = {}) => ({ companyName: `${NAME} Co`, contactPerson: 'Maintenance Lead', phone: '0223456789', whatsapp: '01012345678', carsCount: 12, ...extra });
  const visit = (extra: Record<string, unknown> = {}) => ({ fullName: `${NAME} Visitor`, phone: '01098765432', serviceTypeIds: [], date: '2026-01-05', startTime: '23:00', done: true, ...extra });

  it('stores a contract request and lists it only under its own type', async () => {
    const res = await http().post('/wholesale/maintenance-contracts').send(contract());
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id', 'status']);
    const list = async (type: string) => (await http().get(`/wholesale/requests?limit=50&type=${type}`).set(authed(tokens.wholesale))).body.items.map((r: { id: string }) => r.id);
    expect(await list('contracts')).toContain(res.body.id);
    expect(await list('wholesale')).not.toContain(res.body.id);
    const row = await prisma.wholesaleRequest.findUniqueOrThrow({ where: { id: res.body.id }, include: { items: true } });
    expect(row).toMatchObject({ businessName: `${NAME} Co`, contactPerson: 'Maintenance Lead', whatsapp: '01012345678' });
    expect(row.items.map((i) => i.quantity)).toEqual([12]);
  });

  it('refuses an incomplete or invalid contract request', async () => {
    for (const extra of [{ companyName: ' ' }, { contactPerson: '' }, { phone: 'abc' }, { whatsapp: undefined }, { carsCount: 0 }, { carsCount: 2.5 }, { email: 'a@b.c' }]) {
      expect([JSON.stringify(extra), (await http().post('/wholesale/maintenance-contracts').send(contract(extra))).status]).toEqual([JSON.stringify(extra), 400]);
    }
  });

  it.each([
    ['/bookings/done-template', 'service', 'wholesale', DEFAULT_DONE_TEMPLATE],
    ['/wholesale/contract-template', 'wholesale', 'service', DEFAULT_CONTRACT_TEMPLATE],
  ])('%s is editable by its own staff only and resettable', async (path, allowed, other, fallback) => {
    expect((await http().get(path)).status).toBe(401);
    expect((await http().put(path).set(authed(tokens[other])).send({ template: 'x'.repeat(20) })).status).toBe(403);
    expect((await http().get(path).set(authed(tokens[allowed]))).body).toMatchObject({ template: fallback, isDefault: true });
    expect((await http().put(path).set(authed(tokens[allowed])).send({ template: 'short' })).status).toBe(400);
    const saved = await http().put(path).set(authed(tokens[allowed])).send({ template: 'أهلًا {الاسم}، نص معدل' });
    expect(saved.body).toMatchObject({ template: 'أهلًا {الاسم}، نص معدل', isDefault: false });
    expect((await http().delete(path).set(authed(tokens[allowed]))).body).toMatchObject({ template: fallback, isDefault: true });
  });

  it('lets staff record a done visit at an hour with no online slot, dated at the visit', async () => {
    const res = await http().post('/bookings/manual').set(authed(tokens.service)).send(visit());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'COMPLETED', slotId: null, licenseNumber: '' });
    expect(String(res.body.completedAt).slice(0, 10)).toBe('2026-01-05');
    const found = await http().get(`/customers/history?key=${encodeURIComponent('1098765432')}`).set(authed(tokens.admin));
    expect(JSON.stringify(found.body)).toContain(res.body.bookingRef);
  });

  it('accepts a second visit in an hour that is already taken', async () => {
    const date = nowInBookingZone().date;
    const send = () => http().post('/bookings/manual').set(authed(tokens.admin)).send(visit({ date, startTime: '10:00', done: false }));
    const [a, b] = [await send(), await send()];
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.status).toBe('CONFIRMED');
  });

  it('refuses a future "done" visit, bad input and other roles', async () => {
    const post = (t: string, extra: Record<string, unknown>) => http().post('/bookings/manual').set(authed(t)).send(visit(extra));
    expect((await post(tokens.service, { date: '2999-01-01' })).status).toBe(400);
    expect((await post(tokens.service, { date: '2026-02-30' })).status).toBe(400);
    expect((await post(tokens.service, { startTime: '25:00' })).status).toBe(400);
    expect((await post(tokens.service, { serviceTypeIds: [randomUUID()] })).status).toBe(400);
    expect((await post(tokens.wholesale, {})).status).toBe(403);
    expect((await post(tokens.customer, {})).status).toBe(403);
    expect((await http().post('/bookings/manual').send(visit())).status).toBe(401);
  });
});
