import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './create-test-app';

/** The global limit (300 a minute per address) must not count the website's own server or the photo files. */
describe('rate limit: internal reads and photos', () => {
  let app: INestApplication;
  const KEY = 'k'.repeat(40);
  const OVER_LIMIT = 305;

  beforeAll(async () => {
    process.env.RATE_LIMIT = 'on';
    process.env.INTERNAL_API_KEY = KEY;
    app = await createTestApp();
    await app.listen(0);
  });
  afterAll(async () => {
    process.env.RATE_LIMIT = 'off';
    delete process.env.INTERNAL_API_KEY;
    await app.close();
  });

  async function statuses(send: () => request.Test): Promise<Set<number>> {
    const seen = new Set<number>();
    for (let i = 0; i < OVER_LIMIT; i++) seen.add((await send()).status);
    return seen;
  }

  it('does not count photo files', async () => {
    const seen = await statuses(() => request(app.getHttpServer()).get('/uploads/parts/missing.png'));
    expect(seen.has(429)).toBe(false);
  });

  it('does not count reads that carry the internal key', async () => {
    const seen = await statuses(() => request(app.getHttpServer()).get('/bookings/business-hours').set('x-internal-key', KEY));
    expect([...seen]).toEqual([200]);
  });

  it('still limits a wrong key', async () => {
    const seen = await statuses(() => request(app.getHttpServer()).get('/vehicles?active=true').set('x-internal-key', 'x'.repeat(40)));
    expect(seen.has(429)).toBe(true);
  });

  it('keeps the limit on writes even with the key', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await request(app.getHttpServer()).post('/auth/login').set('x-internal-key', KEY).send({})).status;
    }
    expect(last).toBe(429);
  });
});
