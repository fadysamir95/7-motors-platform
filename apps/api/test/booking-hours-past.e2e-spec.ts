import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './create-test-app';
import { PrismaService } from '../src/prisma/prisma.service';

/** Booking window 10:00-19:00 and past-time refusal (the server is the authority, not the browser). */
describe('Booking hours and past slots (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });

  const ymd = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
  const body = (date: string, startTime: string) => ({ fullName: 'Test User', phone: '01000000000', licenseNumber: 'ABC123', serviceTypeIds: [], date, startTime });

  it('lists only 10:00-18:00 starts (last one ends 19:00) for an ordinary open day', async () => {
    const res = await request(app.getHttpServer()).get(`/bookings/slots?date=${ymd(30)}`);
    const starts = res.body.map((s: { startTime: string }) => s.startTime);
    if (starts.length === 0) return; // that weekday is closed in this database
    expect(starts[0] >= '10:00').toBe(true);
    expect(res.body[res.body.length - 1].endTime <= '19:00').toBe(true);
  });

  it('shows every slot of a past date as unavailable', async () => {
    const res = await request(app.getHttpServer()).get(`/bookings/slots?date=${ymd(-3)}`);
    expect(res.status).toBe(200);
    expect(res.body.every((s: { available: boolean }) => s.available === false)).toBe(true);
  });

  it('refuses a booking for a time that already passed', async () => {
    const res = await request(app.getHttpServer()).post('/bookings').send(body(ymd(-3), '12:00'));
    expect(res.status).toBe(400);
  });

  it.each(['08:00', '09:00', '19:00', '20:00'])('refuses a booking at %s, outside the booking window', async (t) => {
    const res = await request(app.getHttpServer()).post('/bookings').send(body(ymd(30), t));
    expect(res.status).toBe(400);
  });
});
