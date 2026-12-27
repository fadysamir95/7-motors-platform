import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Opening hours: staff can close a weekday or shorten it, and the slot list and booking endpoint both obey. */
describe('Business hours (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  // Registered up front so cleanup also covers a booking left by an earlier, interrupted run.
  const dates: string[] = ['2100-01-04'];
  let managerToken: string;
  let orderToken: string;
  let customerToken: string;
  let saved: { dayOfWeek: number; isClosed: boolean; openTime: string; closeTime: string }[] = [];

  // A far-future Monday, so the day under test is always the same weekday.
  const MONDAY = '2100-01-04';
  const MONDAY_NUM = new Date(MONDAY).getUTCDay();

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const setDay = (token: string, day: number, body: Record<string, unknown>) => http().put(`/bookings/business-hours/${day}`).set(authed(token)).send(body);
  const week = (isClosed: boolean, openTime = '08:00', closeTime = '18:00') => ({ isClosed, openTime, closeTime });
  const book = (date: string, startTime: string) =>
    http().post('/bookings').send({ fullName: 'Hours Test', phone: '01000000000', licenseNumber: 'HRS123', serviceTypeIds: [], date, startTime });

  async function user(label: string, roleName?: RoleName) {
    const email = `hrs-${run}-${label}@example.test`;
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
    saved = (await prisma.businessHour.findMany()).map((r) => ({ dayOfWeek: r.dayOfWeek, isClosed: r.isClosed, openTime: r.openTime, closeTime: r.closeTime }));
    managerToken = await user('manager', 'SERVICE_MANAGER');
    orderToken = await user('order', 'ORDER_MANAGER');
    customerToken = await user('customer');
  });

  afterAll(async () => {
    // Put the opening hours back exactly as the database had them.
    await prisma.businessHour.deleteMany({});
    if (saved.length) await prisma.businessHour.createMany({ data: saved });
    const where = { date: { in: dates.map((d) => new Date(d)) } };
    await prisma.serviceBooking.deleteMany({ where });
    await prisma.bookingSlot.deleteMany({ where });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('lists the whole week publicly, defaulting to open 10:00-20:00 for a day with no saved hours', async () => {
    await prisma.businessHour.deleteMany({});
    const res = await http().get('/bookings/business-hours');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(7);
    expect(res.body.map((d: { dayOfWeek: number }) => d.dayOfWeek)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(res.body[MONDAY_NUM]).toEqual({ dayOfWeek: MONDAY_NUM, ...week(false, '10:00', '20:00') });
  });

  it('accepts closing at 20:00 and refuses anything later', async () => {
    expect((await setDay(managerToken, MONDAY_NUM, week(false, '10:00', '20:00'))).status).toBe(200);
    const slots = (await http().get(`/bookings/slots?date=${MONDAY}`)).body as { startTime: string; endTime: string }[];
    expect(slots[slots.length - 1]).toMatchObject({ startTime: '19:00', endTime: '20:00' });
    expect((await setDay(managerToken, MONDAY_NUM, week(false, '10:00', '21:00'))).status).toBe(400);
  });

  it('closing a weekday empties its slots and stops bookings on it, reopening restores both', async () => {
    expect((await setDay(managerToken, MONDAY_NUM, week(true))).status).toBe(200);
    expect((await http().get('/bookings/business-hours')).body[MONDAY_NUM].isClosed).toBe(true);
    expect((await http().get(`/bookings/slots?date=${MONDAY}`)).body).toEqual([]);
    const refused = await book(MONDAY, '10:00');
    expect(refused.status).toBe(400);
    expect(refused.body.message).toMatch(/closed/i);

    expect((await setDay(managerToken, MONDAY_NUM, week(false))).status).toBe(200);
    expect((await http().get(`/bookings/slots?date=${MONDAY}`)).body).toHaveLength(10);
    expect((await book(MONDAY, '10:00')).status).toBe(201);
  });

  it('shorter hours trim the slot list and refuse a booking outside them', async () => {
    expect((await setDay(managerToken, MONDAY_NUM, week(false, '10:00', '14:00'))).status).toBe(200);
    const slots = (await http().get(`/bookings/slots?date=${MONDAY}`)).body as { startTime: string; endTime: string }[];
    expect(slots.map((s) => s.startTime)).toEqual(['10:00', '11:00', '12:00', '13:00']);
    expect(slots[slots.length - 1].endTime).toBe('14:00');
    expect((await book(MONDAY, '09:00')).status).toBe(400);
    expect((await book(MONDAY, '14:00')).status).toBe(400);
    expect((await book(MONDAY, '13:00')).status).toBe(201);
  });

  it('is for service staff and administrators only', async () => {
    expect((await http().put(`/bookings/business-hours/${MONDAY_NUM}`).send(week(false))).status).toBe(401);
    expect((await setDay(customerToken, MONDAY_NUM, week(false))).status).toBe(403);
    expect((await setDay(orderToken, MONDAY_NUM, week(false))).status).toBe(403);
  });

  it('refuses bad input and leaves the saved hours untouched', async () => {
    await setDay(managerToken, MONDAY_NUM, week(false, '09:00', '16:00'));
    for (const [label, day, body] of [
      ['a day out of range', 7, week(false)],
      ['a negative day', -1, week(false)],
      ['opening after closing', MONDAY_NUM, week(false, '15:00', '10:00')],
      ['opening equal to closing', MONDAY_NUM, week(false, '12:00', '12:00')],
      ['a half hour', MONDAY_NUM, week(false, '09:30', '16:00')],
      ['a time outside 08-18', MONDAY_NUM, week(false, '06:00', '16:00')],
      ['a missing flag', MONDAY_NUM, { openTime: '09:00', closeTime: '16:00' }],
      ['an unknown field', MONDAY_NUM, { ...week(false), extra: 1 }],
    ] as const) {
      const res = await setDay(managerToken, day, body as Record<string, unknown>);
      expect([label, res.status]).toEqual([label, 400]);
    }
    expect((await http().put('/bookings/business-hours/monday').set(authed(managerToken)).send(week(false))).status).toBe(400);
    expect((await http().get('/bookings/business-hours')).body[MONDAY_NUM]).toEqual({ dayOfWeek: MONDAY_NUM, ...week(false, '09:00', '16:00') });
  });
});
