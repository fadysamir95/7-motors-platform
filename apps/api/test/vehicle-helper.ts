import request from 'supertest';

// A real 1x1 PNG.
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Uploads one photo through the staff endpoint and returns its address. */
export async function uploadVehiclePhoto(server: unknown, token: string, buffer: Buffer = PNG) {
  const res = await request(server as never).post('/vehicles/images').set({ Authorization: `Bearer ${token}` }).attach('file', buffer, { filename: 'car.png', contentType: 'image/png' });
  if (res.status !== 201) throw new Error(`photo upload failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.url as string;
}

/** What a new vehicle version needs besides its name: production years and exactly five uploaded photos. */
export async function versionExtras(server: unknown, token: string, years: { yearFrom?: number; yearTo?: number | null } = {}) {
  const images: string[] = [];
  for (let i = 0; i < 5; i++) images.push(await uploadVehiclePhoto(server, token));
  return { yearFrom: years.yearFrom ?? 2010, ...(years.yearTo === undefined ? {} : { yearTo: years.yearTo }), images };
}
