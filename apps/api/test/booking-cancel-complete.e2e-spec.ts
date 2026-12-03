import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/**
 * "Cancel booking" and "service done": the slot is given back on cancel (and only once), a cancelled booking never counts as
 * a completed service, a completed one lands in the customer's history, and the dashboard follows both.
 */
describe('Booking cancel and complete (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: string[] = [];
  const phone = '010' + String(Math.floor(10_000_000 + Math.random() * 89_999_999));
  let staffToken: string;
  let staffId: string;
  // A day far enough ahead that its slots are all in the future, and different per test file run.
  const farDay = () => `2098-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;

  const http = () => request(app.getHttpServer());
  const authed = () => ({ Authorization: `Bearer ${staffToken}` });
  const book = (date: string, startTime = '10:00', over: Record<string, unknown> = {}) =>
    http().post('/bookings').send({ fullName: `Cc ${run}`, phone, licenseNumber: `CC${run}`, serviceTypeIds: [], date, startTime, ...over });
  const cancel = (id: string) => http().patch(`/bookings/${id}/status`).set(authed()).send({ status: 'CANCELLED' });
  const confirmIt = (id: string) => http().patch(`/bookings/${id}/status`).set(authed()).send({ status: 'CONFIRMED' });
  const complete = (id: string) => http().post(`/bookings/${id}/complete`).set(authed()).send({});
  const slotOpen = async (date: string, startTime = '10:00') => (await http().get(`/bookings/slots?date=${date}`)).body.find((s: { startTime: string }) => s.startTime === startTime).available as boolean;
  const histories = async (id: string) => (await prisma.bookingStatusHistory.findMany({ where: { bookingId: id }, orderBy: { createdAt: 'asc' } })).map((h) => h.status);
  const stats = async () => (await http().get('/dashboard/stats?preset=today').set(authed())).body.bookings;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const email = `cc-${run}-staff@example.test`;
    emails.push(email);
    const reg = await http().post('/auth/register').send({ email, password: PASSWORD });
    staffId = reg.body.user.id;
    staffToken = reg.body.accessToken;
    const existing = await prisma.role.findUnique({ where: { name: 'SERVICE_MANAGER' } });
    const role = existing ?? (await prisma.role.create({ data: { name: 'SERVICE_MANAGER' } }));
    if (!existing) createdRoles.push('SERVICE_MANAGER');
    await prisma.userRole.create({ data: { userId: staffId, roleId: role.id } });
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { licenseNumber: `CC${run}` } });
    await prisma.bookingSlot.deleteMany({ where: { date: { gte: new Date('2098-01-01') }, bookings: { none: {} } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles as never[] } } });
    await app.close();
  });

  it('a new booking reserves its slot, and the creation is the first history entry', async () => {
    const date = farDay();
    const res = await book(date);
    expect(res.status).toBe(201);
    expect(await slotOpen(date)).toBe(false);
    expect(await histories(res.body.id)).toEqual(['PENDING_CONFIRMATION']);
  });

  it('cancelling releases the slot straight away, records who and when, and another customer can take it', async () => {
    const date = farDay();
    const a = await book(date);
    await confirmIt(a.body.id);
    const res = await cancel(a.body.id);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELLED');
    expect(await slotOpen(date)).toBe(true);
    const row = await prisma.serviceBooking.findUniqueOrThrow({ where: { id: a.body.id } });
    expect(row.slotId).toBeNull();
    expect(row.date.toISOString().slice(0, 10)).toBe(date); // the original appointment is not overwritten
    expect(row.startTime).toBe('10:00');
    expect(await histories(a.body.id)).toEqual(['PENDING_CONFIRMATION', 'CONFIRMED', 'CANCELLED']);
    const last = (await prisma.bookingStatusHistory.findMany({ where: { bookingId: a.body.id }, orderBy: { createdAt: 'desc' }, take: 1 }))[0];
    expect(last.changedBy).toBe(staffId);

    const other = await book(date, '10:00', { fullName: `Other ${run}`, phone: '01099999999' });
    expect(other.status).toBe(201);
    expect(await slotOpen(date)).toBe(false);
  });

  it('a repeated cancellation (or many at once) is refused and does not free the slot the next customer took', async () => {
    const date = farDay();
    const a = await book(date);
    expect((await cancel(a.body.id)).status).toBe(200);
    const next = await book(date, '10:00', { fullName: `Next ${run}`, phone: '01088888888' });
    expect(next.status).toBe(201);
    expect((await cancel(a.body.id)).status).toBe(409);
    expect(await slotOpen(date)).toBe(false);
    expect((await prisma.serviceBooking.findUniqueOrThrow({ where: { id: next.body.id } })).slotId).not.toBeNull();
    expect(await histories(a.body.id)).toEqual(['PENDING_CONFIRMATION', 'CANCELLED']);

    const b = await book(farDay(), '11:00');
    const results = await Promise.all(Array.from({ length: 5 }, () => cancel(b.body.id)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await histories(b.body.id)).toEqual(['PENDING_CONFIRMATION', 'CANCELLED']);
  });

  it('two customers booking the same slot at the same moment: only one gets it', async () => {
    const date = farDay();
    const results = await Promise.all([book(date, '12:00', { phone: '01077777771' }), book(date, '12:00', { phone: '01077777772' })]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.serviceBooking.count({ where: { licenseNumber: `CC${run}`, date: new Date(date), startTime: '12:00' } })).toBe(1);
  });

  it('completing records who and when, keeps the slot with the booking, and a second click adds nothing', async () => {
    const date = farDay();
    const a = await book(date);
    await confirmIt(a.body.id);
    expect((await complete(a.body.id)).body.status).toBe('COMPLETED');
    expect((await complete(a.body.id)).status).toBe(409);
    expect(await histories(a.body.id)).toEqual(['PENDING_CONFIRMATION', 'CONFIRMED', 'COMPLETED']);
    expect(await slotOpen(date)).toBe(false); // the visit stays on record: nobody else can take that time
    expect((await cancel(a.body.id)).status).toBe(409);
  });

  it('exposes who and when for both endings in the booking list', async () => {
    const done = await book(farDay());
    const gone = await book(farDay());
    await complete(done.body.id);
    await cancel(gone.body.id);
    const list = (await http().get('/bookings?scope=all&limit=100').set(authed())).body.items as { id: string; completedAt: string | null; cancelledAt: string | null; completedBy: string | null; cancelledBy: string | null }[];
    const d = list.find((b) => b.id === done.body.id)!;
    const c = list.find((b) => b.id === gone.body.id)!;
    expect(d.completedAt).toBeTruthy();
    expect(d.cancelledAt).toBeNull();
    expect(c.cancelledAt).toBeTruthy();
    expect(c.completedAt).toBeNull();
    expect(c.cancelledBy).toBeTruthy();
  });

  it('both leave the active lists, and a cancelled booking is not in the completed list', async () => {
    const done = await book(farDay());
    const gone = await book(farDay());
    await complete(done.body.id);
    await cancel(gone.body.id);
    const ids = async (scope: string) => ((await http().get(`/bookings?scope=${scope}&limit=100`).set(authed())).body.items as { id: string }[]).map((b) => b.id);
    for (const scope of ['today', 'upcoming']) {
      expect(await ids(scope)).not.toContain(done.body.id);
      expect(await ids(scope)).not.toContain(gone.body.id);
    }
    expect(await ids('completed')).toContain(done.body.id);
    expect(await ids('completed')).not.toContain(gone.body.id);
  });

  it('the customer history lists the completed service with its details, counts only completed ones, and keeps the cancelled booking marked as cancelled', async () => {
    const p = '010' + String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    const done = await book(farDay(), '10:00', { phone: p });
    const gone = await book(farDay(), '10:00', { phone: p });
    await complete(done.body.id);
    await cancel(gone.body.id);
    const res = await http().get('/customers/history').query({ key: p.slice(-10) }).set(authed());
    expect(res.status).toBe(200);
    const bookings = res.body.timeline.filter((e: { type: string }) => e.type === 'booking') as { id: string; bookingRef: string; status: string; date: string; startTime: string; completedAt: string | null; vehicle: string }[];
    const d = bookings.find((b) => b.id === done.body.id)!;
    expect(d).toMatchObject({ status: 'COMPLETED', startTime: '10:00', bookingRef: done.body.bookingRef });
    expect(d.completedAt).toBeTruthy();
    expect(d.date).toMatch(/^2098-/);
    expect(bookings.find((b) => b.id === gone.body.id)).toMatchObject({ status: 'CANCELLED', completedAt: null });
    expect(res.body.stats.completedBookings).toBe(1); // the cancelled one is not a completed service
    expect(bookings).toHaveLength(2); // one entry per booking, no duplicates
  });

  it('the dashboard follows both: completing and cancelling change the counts', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const make = (n: number) => prisma.serviceBooking.create({ data: { bookingRef: `BK-${run}-d${n}`, fullName: `Cc ${run}`, phone, licenseNumber: `CC${run}`, date: new Date(today), startTime: '10:00', endTime: '11:00', status: 'CONFIRMED' } });
    const [a, b] = [await make(1), await make(2)];
    const before = (await stats()).period;
    expect((await complete(a.id)).status).toBe(201);
    const mid = (await stats()).period;
    expect(mid.completed - before.completed).toBe(1);
    expect(mid.confirmed - before.confirmed).toBe(-1);
    expect((await cancel(b.id)).status).toBe(200);
    const end = (await stats()).period;
    expect(end.cancelled - mid.cancelled).toBe(1);
    expect(end.confirmed - mid.confirmed).toBe(-1);
  });

  it('refuses invalid moves: a cancelled booking cannot be confirmed or completed, a completed one cannot be cancelled or confirmed', async () => {
    const gone = await book(farDay());
    await cancel(gone.body.id);
    expect((await confirmIt(gone.body.id)).status).toBe(409);
    expect((await complete(gone.body.id)).status).toBe(409);
    const done = await book(farDay());
    await complete(done.body.id);
    expect((await confirmIt(done.body.id)).status).toBe(409);
    expect((await cancel(done.body.id)).status).toBe(409);
  });
});
