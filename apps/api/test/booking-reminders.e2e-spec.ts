import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { nowInBookingZone } from '../src/bookings/booking-time';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Tomorrow's bookings for the team to remind, marked once; the customer-facing tracking never shows the mark. */
describe('Booking reminders (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `Pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const refs: string[] = [];
  const phone = `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  let staffToken: string;
  let ordersToken: string;
  const ids: Record<string, string> = {};

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const day = (offset: number) => new Date(new Date(nowInBookingZone().date).getTime() + offset * 86_400_000);

  async function user(label: string, roleName: RoleName) {
    const email = `rem-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: roleName } });
    const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
    if (!existing) createdRoles.push(roleName);
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    return res.body.accessToken as string;
  }

  async function booking(tag: string, date: Date, status: 'CONFIRMED' | 'PENDING_CONFIRMATION' | 'CANCELLED' | 'COMPLETED', startTime = '10:00') {
    const ref = `BK-${run}-${tag}`.toUpperCase();
    refs.push(ref);
    const b = await prisma.serviceBooking.create({
      data: { bookingRef: ref, fullName: `Rem ${tag}`, phone, licenseNumber: 'REM1', internalNotes: 'internal-rem-note', date, startTime, endTime: '11:00', status, statusHistory: { create: [{ status }] } },
    });
    ids[tag] = b.id;
    return ref;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staffToken = await user('svc', 'SERVICE_MANAGER');
    ordersToken = await user('ord', 'ORDER_MANAGER');
    await booking('late', day(1), 'CONFIRMED', '15:00');
    await booking('early', day(1), 'PENDING_CONFIRMATION', '09:00');
    await booking('cancelled', day(1), 'CANCELLED');
    await booking('done', day(1), 'COMPLETED');
    await booking('today', day(0), 'CONFIRMED');
    await booking('later', day(2), 'CONFIRMED');
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { bookingRef: { in: refs } } });
    await prisma.userRole.deleteMany({ where: { user: { email: { in: emails } } } });
    await prisma.auditLog.deleteMany({ where: { user: { email: { in: emails } } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  const mine = async () => {
    const res = await http().get('/bookings/reminders').set(authed(staffToken));
    expect(res.status).toBe(200);
    return res.body as { date: string; items: { id: string; startTime: string; remindedAt: string | null; remindedBy: string | null }[] };
  };
  const tag = (id: string) => Object.keys(ids).find((k) => ids[k] === id);

  it("lists only tomorrow's active bookings (Cairo day), earliest first", async () => {
    const body = await mine();
    expect(body.date).toBe(day(1).toISOString().slice(0, 10));
    expect(body.items.filter((i) => tag(i.id)).map((i) => tag(i.id))).toEqual(['early', 'late']);
  });

  it('marks a booking once, records who, and answers 409 on a repeat', async () => {
    const first = await http().post(`/bookings/${ids.early}/reminded`).set(authed(staffToken));
    expect(first.status).toBe(201);
    const again = await http().post(`/bookings/${ids.early}/reminded`).set(authed(staffToken));
    expect(again.status).toBe(409);
    const item = (await mine()).items.find((i) => i.id === ids.early)!;
    expect(item.remindedAt).not.toBeNull();
    expect(item.remindedBy).toBe(`rem-${run}-svc`);
    expect((await mine()).items.find((i) => i.id === ids.late)!.remindedAt).toBeNull();
    const lines = await prisma.bookingStatusHistory.count({ where: { bookingId: ids.early, note: 'Reminder opened' } });
    expect(lines).toBe(1);
  });

  it('leaves one line when two people click at the same moment', async () => {
    const codes = (await Promise.all([1, 2, 3, 4].map(() => http().post(`/bookings/${ids.late}/reminded`).set(authed(staffToken))))).map((r) => r.status).sort();
    expect(codes).toEqual([201, 409, 409, 409]);
    expect(await prisma.bookingStatusHistory.count({ where: { bookingId: ids.late, note: 'Reminder opened' } })).toBe(1);
  });

  it('refuses a cancelled or completed booking (409) and an unknown one (404)', async () => {
    expect((await http().post(`/bookings/${ids.cancelled}/reminded`).set(authed(staffToken))).status).toBe(409);
    expect((await http().post(`/bookings/${ids.done}/reminded`).set(authed(staffToken))).status).toBe(409);
    expect((await http().post(`/bookings/${randomUUID()}/reminded`).set(authed(staffToken))).status).toBe(404);
    expect((await http().post('/bookings/not-a-uuid/reminded').set(authed(staffToken))).status).toBe(400);
  });

  it('keeps the mark out of the customer tracking page and the completion data', async () => {
    const res = await http().post('/bookings/track').send({ bookingRef: `BK-${run}-early`, phone });
    expect(res.status).toBe(201);
    expect(res.body.history).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toContain('Reminder');
    const done = await http().post(`/bookings/${ids.early}/complete`).set(authed(staffToken)).send({});
    expect(done.status).toBe(201);
    const list = await http().get('/bookings?scope=completed&limit=50').set(authed(staffToken));
    const row = (list.body.items as { id: string; completedAt: string | null }[]).find((b) => b.id === ids.early)!;
    expect(row.completedAt).not.toBeNull();
  });

  it('is only for booking staff', async () => {
    expect((await http().get('/bookings/reminders').set(authed(ordersToken))).status).toBe(403);
    expect((await http().get('/bookings/reminders')).status).toBe(401);
    expect((await http().post(`/bookings/${ids.later}/reminded`).set(authed(ordersToken))).status).toBe(403);
    expect((await http().post(`/bookings/${ids.later}/reminded`)).status).toBe(401);
  });
});
