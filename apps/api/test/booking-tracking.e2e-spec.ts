import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** Booking tracking for customers without an account: booking reference plus the phone used when booking. */
describe('Booking tracking (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const refs: string[] = [];
  const typeIds: string[] = [];
  const phone = `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const ref = `BK-${run}-1`.toUpperCase();
  let seq = 0;
  let serviceTypeId: string;

  const http = () => request(app.getHttpServer());
  const track = (bookingRef: string, p: string) => http().post('/bookings/track').send({ bookingRef, phone: p });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    serviceTypeId = (
      await prisma.serviceType.create({ data: { slug: `trk-${run}`, translations: { create: [{ locale: 'ar', name: `خدمة ${run}` }, { locale: 'en', name: `Service ${run}` }] } } })
    ).id;
    typeIds.push(serviceTypeId);
    refs.push(ref);
    await prisma.serviceBooking.create({
      data: {
        bookingRef: ref,
        fullName: 'Track Customer',
        phone,
        licenseNumber: 'SECRET-PLATE-1',
        vin: 'SECRETVIN123',
        notes: 'customer note',
        internalNotes: 'internal-note-xyz',
        date: new Date('2100-01-06'),
        startTime: '10:00',
        endTime: '11:00',
        status: 'CONFIRMED',
        services: { create: [{ serviceTypeId }] },
        statusHistory: { create: [{ status: 'PENDING_CONFIRMATION', note: 'staff secret', changedBy: 'staff-user-id' }, { status: 'CONFIRMED', note: 'staff secret 2', changedBy: 'staff-user-id' }] },
      },
    });
  });

  afterAll(async () => {
    await prisma.serviceBooking.deleteMany({ where: { bookingRef: { in: refs } } });
    await prisma.serviceType.deleteMany({ where: { id: { in: typeIds } } });
    await app.close();
  });

  it('returns the booking summary for the right reference and phone', async () => {
    const res = await track(ref, phone);
    expect(res.status).toBe(201);
    expect(res.body.bookingRef).toBe(ref);
    expect(res.body.status).toBe('CONFIRMED');
    expect(res.body.startTime).toBe('10:00');
    expect(res.body.services).toHaveLength(1);
    expect(res.body.services[0].translations.map((t: { name: string }) => t.name).sort()).toEqual([`Service ${run}`, `خدمة ${run}`].sort());
    expect(res.body.history.map((h: { status: string }) => h.status)).toEqual(['PENDING_CONFIRMATION', 'CONFIRMED']);
  });

  it('accepts the reference in lower case and the phone written another way', async () => {
    expect((await track(ref.toLowerCase(), `+2 ${phone.slice(1, 4)} ${phone.slice(4)}`)).status).toBe(201);
  });

  it('answers the same 404 for a wrong phone, a wrong reference and a reference that does not exist', async () => {
    const wrongPhone = await track(ref, '01099999999');
    const wrongRef = await track(`BK-${run}-2`, phone);
    const missing = await track('BK-0000000000000-0', phone);
    for (const r of [wrongPhone, wrongRef, missing]) expect(r.status).toBe(404);
    expect(wrongPhone.body).toEqual(missing.body);
    expect(wrongRef.body).toEqual(missing.body);
  });

  it('never returns staff notes, staff ids, the plate, the VIN, the phone or internal ids', async () => {
    const text = JSON.stringify((await track(ref, phone)).body);
    for (const secret of ['internal-note-xyz', 'staff secret', 'staff-user-id', 'SECRET-PLATE-1', 'SECRETVIN123', 'customer note', 'Track Customer', phone, 'changedBy', 'internalNotes', 'licenseNumber']) expect(text).not.toContain(secret);
  });

  it.each([
    ['no reference', { phone }],
    ['no phone', { bookingRef: ref }],
    ['a phone that is not a number', { bookingRef: ref, phone: 'abc' }],
    ['a reference that looks wrong', { bookingRef: '!', phone }],
    ['an unknown field', { bookingRef: ref, phone, extra: 1 }],
  ])('refuses %s with 400', async (_name, body) => {
    expect((await http().post('/bookings/track').send(body)).status).toBe(400);
  });

  describe('rate limit', () => {
    beforeAll(() => { process.env.RATE_LIMIT = 'on'; });
    afterAll(() => { process.env.RATE_LIMIT = 'off'; });

    it('stops guessing after 10 tries from one address', async () => {
      const codes: number[] = [];
      for (let i = 0; i < 12; i++) codes.push((await track(`BK-0-${i}${seq++}`.padEnd(10, '0'), '01011112222')).status);
      expect(codes.slice(0, 10).every((c) => c === 404)).toBe(true);
      expect(codes.slice(10)).toEqual([429, 429]);
    });
  });
});
