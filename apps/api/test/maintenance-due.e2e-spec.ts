import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { BookingStatus, RoleName } from '@prisma/client';
import request from 'supertest';
import { nowInBookingZone } from '../src/bookings/booking-time';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Customers due for their next maintenance: who is listed, the one-time mark, and that the mark changes nothing else. */
describe('Due maintenance (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8).toUpperCase();
  const users: string[] = [];
  const ids: Record<string, string> = {};
  const phones: Record<string, string> = {};
  let staff: string;
  let orders: string;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: 'Bearer ' + t });
  const day = (offset: number) => new Date(Date.parse(nowInBookingZone().date) + offset * 86_400_000);
  const doneAt = new Date(Date.now() - 250 * 86_400_000);
  const phoneFor = (who: string) => (phones[who] ??= '010' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0'));

  async function token(role: RoleName) {
    const saved = await prisma.role.upsert({ where: { name: role }, update: {}, create: { name: role } });
    const user = await prisma.user.create({
      data: { email: 'due-' + run + role + '@example.test', passwordHash: 'x', firstName: 'Due', lastName: 'Staff', roles: { create: { roleId: saved.id } } },
    });
    users.push(user.id);
    return app.get(JwtService).sign({ sub: user.id });
  }

  async function visit(tag: string, who: string, offset: number, status: BookingStatus = 'COMPLETED', phone = phoneFor(who)) {
    const b = await prisma.serviceBooking.create({
      data: {
        bookingRef: 'BK-' + run + '-' + tag.toUpperCase(), fullName: 'Due ' + who, phone, licenseNumber: 'DUE1', internalNotes: 'internal-due-note',
        date: day(offset), startTime: '10:00', endTime: '11:00', status,
        statusHistory: { create: [{ status, createdAt: doneAt }] },
      },
    });
    ids[tag] = b.id;
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff = await token('SERVICE_MANAGER');
    orders = await token('ORDER_MANAGER');
    await visit('due', 'due', -250);
    await visit('older', 'due', -600);
    await visit('recent', 'recent', -30);
    await visit('oldbutback', 'back', -400);
    await visit('cameback', 'back', -20);
    await visit('booked', 'booked', -300);
    await visit('upcoming', 'booked', 3, 'CONFIRMED', '+20' + phoneFor('booked').slice(1));
    await visit('forgotten', 'forgot', -300);
    await visit('stale', 'forgot', -100, 'CONFIRMED');
    await visit('neverdone', 'never', -300, 'CANCELLED');
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { id: { in: Object.values(ids) } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  type Item = { id: string; remindedAt: string | null; remindedBy: string | null };
  const listed = async (query = '') => {
    const res = await http().get('/bookings/due-maintenance' + query).set(authed(staff)).expect(200);
    const tags = (res.body.items as Item[]).map((i) => Object.keys(ids).find((k) => ids[k] === i.id)).filter(Boolean);
    return { body: res.body, tags };
  };

  it('lists a customer once, by the latest visit, unless they came back or have a booking ahead', async () => {
    const { body, tags } = await listed();
    expect(body.months).toBe(6);
    expect(tags.sort()).toEqual(['due', 'forgotten']);
    expect(JSON.stringify(body)).not.toContain('internal-due-note');
  });

  it('follows the chosen number of months and refuses a bad one', async () => {
    expect((await listed('?months=12')).tags).toEqual([]);
    for (const bad of ['0', '25', 'x']) await http().get('/bookings/due-maintenance?months=' + bad).set(authed(staff)).expect(400);
  });

  it('is for service staff only', async () => {
    await http().get('/bookings/due-maintenance').expect(401);
    await http().get('/bookings/due-maintenance').set(authed(orders)).expect(403);
    await http().post('/bookings/' + ids.due + '/maintenance-reminded').set(authed(orders)).expect(403);
  });

  it('marks once, also when two people click together, and keeps the completion time', async () => {
    const send = (id: string) => http().post('/bookings/' + id + '/maintenance-reminded').set(authed(staff));
    const both = await Promise.all([send(ids.due), send(ids.due)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    await send(ids.upcoming).expect(409);
    await send(randomUUID()).expect(404);

    const item = (await listed()).body.items.find((i: Item) => i.id === ids.due);
    expect(item.remindedAt).toBeTruthy();
    expect(item.remindedBy).toBe('Due Staff');

    const detail = await http().get('/bookings/' + ids.due).set(authed(staff)).expect(200);
    expect(detail.body.completedAt).toBe(doneAt.toISOString());
    expect(detail.body.completedBy).toBeNull();
    const list = await http().get('/bookings?scope=all&search=BK-' + run + '-DUE').set(authed(staff)).expect(200);
    expect(list.body.items[0].completedAt).toBe(doneAt.toISOString());
    const history = await http().get('/customers/history?key=' + phones.due.slice(-10)).set(authed(staff)).expect(200);
    expect(history.body.timeline.find((t: { id: string }) => t.id === ids.due).completedAt).toBe(doneAt.toISOString());

    const tracked = await http().post('/bookings/track').send({ bookingRef: 'BK-' + run + '-DUE', phone: phones.due }).expect(201);
    expect(tracked.body.history).toHaveLength(1);
  });
});
