import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { slotEnd } from '../src/bookings/booking-time';
import { createTestApp } from './create-test-app';

/** Staff can close a day or some hours for new appointments, see what is closed, and open it again. */
describe('Bookings: blocked hours (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const dates: string[] = [];
  const bookingIds: string[] = [];
  let manager: string;
  let customer: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  // A Wednesday far in the future, a different one per test, so tests never share hours.
  const freshDate = () => {
    const d = new Date(Date.UTC(2100, 0, 6 + 7 * (Math.floor(Math.random() * 3000) + 400 + seq++))).toISOString().slice(0, 10);
    dates.push(d);
    return d;
  };
  const block = (body: unknown, token = manager) => http().post('/bookings/blocks').set(auth(token)).send(body as object);
  const unblock = (qs: string, token = manager) => http().delete(`/bookings/blocks?${qs}`).set(auth(token));
  const slots = async (date: string) => (await http().get(`/bookings/slots?date=${date}`)).body as { startTime: string; available: boolean }[];
  const unavailable = async (date: string) => (await slots(date)).filter((s) => !s.available).map((s) => s.startTime);
  const rows = (date: string) => prisma.blockedSlot.count({ where: { date: new Date(date) } });

  async function user(role?: RoleName) {
    const email = `bb-${role ?? 'cust'}-${run}@example.test`;
    emails.push(email);
    const reg = await http().post('/auth/register').send({ email, password: PASSWORD });
    if (role) {
      const existing = await prisma.role.findUnique({ where: { name: role } });
      const r = existing ?? (await prisma.role.create({ data: { name: role } }));
      if (!existing) createdRoles.push(role);
      await prisma.userRole.create({ data: { userId: reg.body.user.id, roleId: r.id } });
    }
    return reg.body.accessToken as string;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    manager = await user('SERVICE_MANAGER');
    customer = await user();
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { id: { in: bookingIds } } });
    const ds = dates.map((d) => new Date(d));
    await prisma.blockedSlot.deleteMany({ where: { date: { in: ds } } });
    await prisma.bookingSlot.deleteMany({ where: { date: { in: ds } } });
    await prisma.blockedSlot.deleteMany({ where: { date: new Date('2020-01-01') } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('closes a whole day: every hour is unavailable and the list shows one range with the reason', async () => {
    const date = freshDate();
    const all = (await slots(date)).map((s) => s.startTime);
    expect(all.length).toBeGreaterThan(0);
    const res = await block({ date, reason: 'Holiday' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ blocked: all.length, alreadyBlocked: 0, bookingsInRange: 0 });
    expect(await unavailable(date)).toEqual(all);
    const list = await http().get('/bookings/blocks').set(auth(manager));
    expect(list.body.items.filter((i: { date: string }) => i.date === date)).toEqual([{ date, from: all[0], to: slotEnd(all[all.length - 1]), reason: 'Holiday', slots: all.length }]);
  });

  it('closes only the hours in a range and leaves the others bookable', async () => {
    const date = freshDate();
    expect((await block({ date, from: '12:00', to: '14:00' })).status).toBe(201);
    expect(await unavailable(date)).toEqual(['12:00', '13:00']);
    const list = await http().get('/bookings/blocks').set(auth(manager));
    expect(list.body.items.find((i: { date: string }) => i.date === date)).toMatchObject({ from: '12:00', to: '14:00', slots: 2 });
  });

  it('refuses a booking into a blocked hour', async () => {
    const date = freshDate();
    await block({ date, from: '15:00', to: '16:00' });
    const res = await http().post('/bookings').send({ fullName: 'Blocked Test', phone: '01000000000', licenseNumber: 'ABC123', serviceTypeIds: [], date, startTime: '15:00' });
    expect(res.status).toBe(409);
  });

  it('repeating a request blocks nothing twice', async () => {
    const date = freshDate();
    await block({ date, from: '10:00', to: '12:00' });
    const again = await block({ date, from: '10:00', to: '13:00' });
    expect(again.body).toMatchObject({ blocked: 1, alreadyBlocked: 2 });
    expect(await rows(date)).toBe(3);
  });

  it('warns about active bookings in that time (409 HAS_BOOKINGS) and blocks nothing, until confirmed; the booking is kept', async () => {
    const date = freshDate();
    const booked = await http().post('/bookings').send({ fullName: 'Already Booked', phone: '01000000000', licenseNumber: 'ABC123', serviceTypeIds: [], date, startTime: '13:00' });
    expect(booked.status).toBe(201);
    bookingIds.push(booked.body.id);

    const warned = await block({ date, from: '12:00', to: '15:00' });
    expect(warned.status).toBe(409);
    expect(warned.body.code).toBe('HAS_BOOKINGS');
    expect(warned.body.bookings).toEqual([expect.objectContaining({ id: booked.body.id, startTime: '13:00', fullName: 'Already Booked' })]);
    expect(await rows(date)).toBe(0);

    const forced = await block({ date, from: '12:00', to: '15:00', confirm: true });
    expect(forced.status).toBe(201);
    expect(forced.body).toMatchObject({ blocked: 3, bookingsInRange: 1 });
    expect((await prisma.serviceBooking.findUniqueOrThrow({ where: { id: booked.body.id } })).status).not.toBe('CANCELLED');
  });

  it('a cancelled booking does not count as a conflict', async () => {
    const date = freshDate();
    const booked = await http().post('/bookings').send({ fullName: 'Cancelled One', phone: '01000000000', licenseNumber: 'ABC123', serviceTypeIds: [], date, startTime: '11:00' });
    bookingIds.push(booked.body.id);
    await prisma.serviceBooking.update({ where: { id: booked.body.id }, data: { status: 'CANCELLED' } });
    expect((await block({ date, from: '11:00', to: '12:00' })).status).toBe(201);
  });

  it('opens a range again, resets the slot mark, and 404s when nothing is blocked there', async () => {
    const date = freshDate();
    await block({ date, from: '10:00', to: '14:00' });
    expect((await unblock(`date=${date}&from=11:00&to=13:00`)).body).toEqual({ removed: 2 });
    expect(await unavailable(date)).toEqual(['10:00', '13:00']);
    expect((await unblock(`date=${date}&from=11:00&to=13:00`)).status).toBe(404);
    expect((await unblock(`date=${date}`)).body).toEqual({ removed: 2 });
    expect(await unavailable(date)).toEqual([]);
    expect(await rows(date)).toBe(0);
  });

  it('lists only today and later', async () => {
    await prisma.blockedSlot.create({ data: { date: new Date('2020-01-01'), startTime: '10:00' } });
    const list = await http().get('/bookings/blocks').set(auth(manager));
    expect(list.body.items.some((i: { date: string }) => i.date === '2020-01-01')).toBe(false);
  });

  it.each([
    ['a date that has passed', () => ({ date: '2020-01-06' })],
    ['a malformed date', () => ({ date: '06/01/2100' })],
    ['from without to', () => ({ date: freshDate(), from: '12:00' })],
    ['to before from', () => ({ date: freshDate(), from: '14:00', to: '12:00' })],
    ['equal hours', () => ({ date: freshDate(), from: '12:00', to: '12:00' })],
    ['a half hour', () => ({ date: freshDate(), from: '12:30', to: '14:00' })],
    ['an hour outside the booking window', () => ({ date: freshDate(), from: '07:00', to: '09:00' })],
    ['a reason that is too long', () => ({ date: freshDate(), reason: 'x'.repeat(201) })],
    ['an unknown field', () => ({ date: freshDate(), extra: 1 })],
  ])('refuses %s with 400 and blocks nothing', async (_label, make) => {
    const body = make();
    const before = await prisma.blockedSlot.count();
    expect((await block(body)).status).toBe(400);
    expect(await prisma.blockedSlot.count()).toBe(before);
  });

  it('keeps the older one-slot route working, now with validation', async () => {
    const date = freshDate();
    const res = await http().post('/bookings/block-slot').set(auth(manager)).send({ date, startTime: '16:00', reason: 'one slot' });
    expect(res.status).toBe(201);
    expect(await unavailable(date)).toEqual(['16:00']);
    expect((await http().post('/bookings/block-slot').set(auth(manager)).send({ date, startTime: 'noon' })).status).toBe(400);
  });

  it('is for staff only', async () => {
    const date = freshDate();
    expect((await block({ date }, customer)).status).toBe(403);
    expect((await http().post('/bookings/blocks').send({ date })).status).toBe(401);
    expect((await http().get('/bookings/blocks').set(auth(customer))).status).toBe(403);
    expect((await http().get('/bookings/blocks')).status).toBe(401);
    expect((await unblock(`date=${date}`, customer)).status).toBe(403);
    expect(await rows(date)).toBe(0);
  });
});
