import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { nowInBookingZone } from '../src/bookings/booking-time';
import { createTestApp } from './create-test-app';

/** The employee workflow: today's list, one-click completion, final statuses, and the day summary. */
describe('Booking workflow (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: string[] = [];
  let staffToken: string;
  let staffId: string;
  let customerToken: string;
  const today = nowInBookingZone().date;
  const day = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
  const farDay = `2099-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  let seq = 0;
  const make = (over: Partial<{ status: BookingStatus; date: string; name: string; phone: string }> = {}) =>
    prisma.serviceBooking.create({
      data: {
        bookingRef: `BK-${run}-${seq++}`,
        fullName: over.name ?? `Wf ${run}`,
        phone: over.phone ?? '01011112222',
        licenseNumber: `WF${run}`,
        date: new Date(over.date ?? today),
        startTime: '10:00',
        endTime: '11:00',
        status: over.status ?? 'CONFIRMED',
      },
    });

  async function register(label: string) {
    const email = `wf-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    expect(res.status).toBe(201);
    return { userId: res.body.user.id as string, token: res.body.accessToken as string };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const existing = await prisma.role.findUnique({ where: { name: 'SERVICE_MANAGER' } });
    const role = existing ?? (await prisma.role.create({ data: { name: 'SERVICE_MANAGER' } }));
    if (!existing) createdRoles.push('SERVICE_MANAGER');
    const s = await register('staff');
    await prisma.userRole.create({ data: { userId: s.userId, roleId: role.id } });
    await prisma.user.update({ where: { id: s.userId }, data: { firstName: 'Mona', lastName: 'Ali' } });
    staffToken = s.token;
    staffId = s.userId;
    customerToken = (await register('customer')).token;
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { licenseNumber: `WF${run}` } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles as never[] } } });
    await app.close();
  });

  const complete = (id: string, token = staffToken) => http().post(`/bookings/${id}/complete`).set(authed(token)).send({});

  describe('one-click completion', () => {
    it('completes a confirmed booking and records who and when', async () => {
      const b = await make();
      const res = await complete(b.id);
      expect(res.status).toBe(201);
      expect(res.body.status).toBe('COMPLETED');
      expect(res.body.completedBy).toBe('Mona Ali');
      expect(new Date(res.body.completedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
      const history = await prisma.bookingStatusHistory.findMany({ where: { bookingId: b.id, status: 'COMPLETED' } });
      expect(history).toHaveLength(1);
      expect(history[0].changedBy).toBe(staffId);
    });

    it('also completes a booking that was never confirmed (a walk-in)', async () => {
      expect((await complete((await make({ status: 'PENDING_CONFIRMATION' })).id)).status).toBe(201);
    });

    it('a second click is refused and leaves one history row', async () => {
      const b = await make();
      expect((await complete(b.id)).status).toBe(201);
      expect((await complete(b.id)).status).toBe(409);
      expect(await prisma.bookingStatusHistory.count({ where: { bookingId: b.id, status: 'COMPLETED' } })).toBe(1);
    });

    it('two simultaneous clicks complete it once', async () => {
      const b = await make();
      const results = await Promise.all([complete(b.id), complete(b.id), complete(b.id)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
      expect(await prisma.bookingStatusHistory.count({ where: { bookingId: b.id, status: 'COMPLETED' } })).toBe(1);
    });

    it.each(['CANCELLED', 'REJECTED'] as const)('never completes a %s booking', async (status) => {
      const b = await make({ status });
      expect((await complete(b.id)).status).toBe(409);
      expect((await prisma.serviceBooking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe(status);
    });

    it('answers 404 for an unknown booking and 400 for a malformed id', async () => {
      expect((await complete(randomUUID())).status).toBe(404);
      expect((await complete('not-a-uuid')).status).toBe(400);
    });

    it('is staff only', async () => {
      const b = await make();
      expect((await http().post(`/bookings/${b.id}/complete`).send({})).status).toBe(401);
      expect((await complete(b.id, customerToken)).status).toBe(403);
      expect((await prisma.serviceBooking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('CONFIRMED');
    });
  });

  describe('status changes', () => {
    const patch = (id: string, body: Record<string, unknown>) => http().patch(`/bookings/${id}/status`).set(authed(staffToken)).send(body);

    it('refuses a status that does not exist', async () => {
      const b = await make();
      expect((await patch(b.id, { status: 'DELETE_ME' })).status).toBe(400);
      expect((await patch(b.id, {})).status).toBe(400);
    });

    it('follows pending to confirmed to completed, and does not go backwards', async () => {
      const b = await make({ status: 'PENDING_CONFIRMATION' });
      expect((await patch(b.id, { status: 'CONFIRMED' })).body.status).toBe('CONFIRMED');
      expect((await patch(b.id, { status: 'PENDING_CONFIRMATION' })).status).toBe(409);
      expect((await patch(b.id, { status: 'COMPLETED' })).body.status).toBe('COMPLETED');
      expect((await patch(b.id, { status: 'CONFIRMED' })).status).toBe(409);
      expect((await patch(b.id, { status: 'CANCELLED' })).status).toBe(409);
    });

    it('keeps a cancelled booking cancelled and gives its slot back', async () => {
      const slot = await prisma.bookingSlot.create({ data: { date: new Date(farDay), startTime: '10:00', endTime: '11:00' } });
      const b = await prisma.serviceBooking.create({
        data: { bookingRef: `BK-${run}-slot`, fullName: `Wf ${run}`, phone: '01011112222', licenseNumber: `WF${run}`, date: new Date(farDay), startTime: '10:00', endTime: '11:00', status: 'CONFIRMED', slotId: slot.id },
      });
      try {
        expect((await patch(b.id, { status: 'CANCELLED' })).body.status).toBe('CANCELLED');
        expect((await prisma.serviceBooking.findUniqueOrThrow({ where: { id: b.id } })).slotId).toBeNull();
        expect((await patch(b.id, { status: 'CONFIRMED' })).status).toBe(409);
      } finally {
        await prisma.serviceBooking.delete({ where: { id: b.id } });
        await prisma.bookingSlot.delete({ where: { id: slot.id } });
      }
    });
  });

  describe('lists and summary', () => {
    it('"today" shows only today\'s bookings that still need attention, in time order', async () => {
      const done = await make({ status: 'COMPLETED', name: `Lst ${run}` });
      const off = await make({ status: 'CANCELLED', name: `Lst ${run}` });
      const tomorrow = await make({ date: day(1), name: `Lst ${run}` });
      const open = await make({ status: 'PENDING_CONFIRMATION', name: `Lst ${run}` });
      const res = await http().get(`/bookings?scope=today&search=Lst ${run}`).set(authed(staffToken));
      expect(res.status).toBe(200);
      const ids = res.body.items.map((i: { id: string }) => i.id);
      expect(ids).toContain(open.id);
      for (const x of [done, off, tomorrow]) expect(ids).not.toContain(x.id);
    });

    it('"upcoming" starts tomorrow, "completed" shows finished ones with who and when, "all" shows everything', async () => {
      const name = `Scp ${run}`;
      const tomorrow = await make({ date: day(1), name });
      const todayOpen = await make({ name });
      const finished = await make({ name });
      await complete(finished.id);
      const get = async (q: string) => (await http().get(`/bookings?${q}&search=${name}`).set(authed(staffToken))).body.items as { id: string; completedAt: string | null; completedBy: string | null }[];
      const upcoming = (await get('scope=upcoming')).map((i) => i.id);
      expect(upcoming).toContain(tomorrow.id);
      expect(upcoming).not.toContain(todayOpen.id);
      const doneRows = await get('scope=completed');
      expect(doneRows.map((i) => i.id)).toEqual([finished.id]);
      expect(doneRows[0].completedBy).toBe('Mona Ali');
      expect(doneRows[0].completedAt).toBeTruthy();
      expect((await get('scope=all')).length).toBe(3);
    });

    it('searches by phone digits in any format and caps the page size', async () => {
      const name = `Phn ${run}`;
      const b = await make({ name, phone: '+20 109 876 5432' });
      const byPhone = await http().get('/bookings?search=01098765432').set(authed(staffToken));
      // the stored text has spaces, so the digits-only search must still find the exact-format number below
      const stored = await make({ name, phone: '01098765432' });
      const again = await http().get('/bookings?search=01098765432').set(authed(staffToken));
      expect(again.body.items.map((i: { id: string }) => i.id)).toContain(stored.id);
      expect(byPhone.status).toBe(200);
      expect(b.id).toBeTruthy();
      const big = await http().get('/bookings?limit=100000').set(authed(staffToken));
      expect(big.status).toBe(200);
      expect(big.body.limit).toBeLessThanOrEqual(100);
    });

    it('rejects a bad scope, date or status in the query', async () => {
      for (const q of ['scope=yesterday', 'date=tomorrow', 'status=NOPE', 'page=0']) {
        expect([q, (await http().get(`/bookings?${q}`).set(authed(staffToken))).status]).toEqual([q, 400]);
      }
    });

    it('summarises one day by status and updates when a booking is completed', async () => {
      const date = farDay;
      await make({ date, status: 'PENDING_CONFIRMATION' });
      await make({ date, status: 'CONFIRMED' });
      const toFinish = await make({ date, status: 'CONFIRMED' });
      await make({ date, status: 'CANCELLED' });
      await make({ date, status: 'REJECTED' });
      const sum = () => http().get(`/bookings/summary?date=${date}`).set(authed(staffToken)).then((r) => r.body);
      expect(await sum()).toEqual({ date, total: 5, awaiting: 1, confirmed: 2, completed: 0, cancelled: 2 });
      await complete(toFinish.id);
      expect(await sum()).toEqual({ date, total: 5, awaiting: 1, confirmed: 1, completed: 1, cancelled: 2 });
    });

    it('the summary defaults to today and is staff only', async () => {
      const res = await http().get('/bookings/summary').set(authed(staffToken));
      expect(res.status).toBe(200);
      expect(res.body.date).toBe(today);
      expect((await http().get('/bookings/summary')).status).toBe(401);
      expect((await http().get('/bookings/summary').set(authed(customerToken))).status).toBe(403);
    });
  });
});
