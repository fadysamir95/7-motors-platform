import { randomUUID } from 'crypto';
import { existsSync } from 'fs';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { MAX_IMAGE_BYTES, uploadDir } from '../src/vehicles/vehicle-images';
import { createTestApp } from './create-test-app';

// A real 1x1 PNG, and the first bytes of a JPEG and a WebP file.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

/** Staff upload a photo for a vehicle model: what is accepted, where it is served from and how it is cleaned up. */
describe('Vehicle model photos (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const modelIds: string[] = [];
  let adminToken: string;
  let inventoryToken: string;
  let orderToken: string;
  let customerToken: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });

  async function user(label: string, roleName?: RoleName) {
    const email = `img-${run}-${label}@example.test`;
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

  async function newModel() {
    const m = await prisma.vehicleModel.create({ data: { name: `Img ${run} ${seq}`, slug: `img-${run}-${seq++}` } });
    modelIds.push(m.id);
    return m.id;
  }

  const upload = (id: string, token: string, file: Buffer, filename = 'car.png', type = 'image/png') =>
    http().post(`/vehicles/${id}/image`).set(authed(token)).attach('file', file, { filename, contentType: type });
  const fileName = (url: string) => url.split('/').pop() as string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    adminToken = await user('admin', 'ADMIN');
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
    orderToken = await user('order', 'ORDER_MANAGER');
    customerToken = await user('customer');
  });

  afterAll(async () => {
    await prisma.vehicleModel.deleteMany({ where: { id: { in: modelIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('stores a photo, shows it on the model and serves it publicly with the right headers', async () => {
    const id = await newModel();
    const res = await upload(id, inventoryToken, PNG);
    expect(res.status).toBe(201);
    expect(res.body.imageUrl).toMatch(/^\/uploads\/vehicles\/[0-9a-f-]{36}\.png$/);

    const served = await http().get(res.body.imageUrl);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(served.body, PNG)).toBe(0);

    const model = await http().get(`/vehicles/${id}`);
    expect(model.body.imageUrl).toBe(res.body.imageUrl);
  });

  it('accepts JPEG and WebP, deciding the type from the bytes', async () => {
    const jpeg = await upload(await newModel(), adminToken, JPEG, 'x.bin', 'application/octet-stream');
    expect(jpeg.status).toBe(201);
    expect(jpeg.body.imageUrl).toMatch(/\.jpg$/);
    const webp = await upload(await newModel(), adminToken, WEBP, 'x.bin', 'application/octet-stream');
    expect(webp.status).toBe(201);
    expect(webp.body.imageUrl).toMatch(/\.webp$/);
  });

  it('refuses files that are not PNG, JPEG or WebP, whatever their name or declared type', async () => {
    const id = await newModel();
    for (const [label, body, name, type] of [
      ['html as png', Buffer.from('<html><script>alert(1)</script></html>'), 'a.png', 'image/png'],
      ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'a.svg', 'image/svg+xml'],
      ['gif', Buffer.from('GIF89a......'), 'a.gif', 'image/gif'],
      ['empty', Buffer.alloc(0), 'a.png', 'image/png'],
    ] as const) {
      const res = await upload(id, adminToken, body, name, type);
      expect([label, res.status]).toEqual([label, 400]);
    }
    expect((await prisma.vehicleModel.findUniqueOrThrow({ where: { id } })).imageUrl).toBeNull();
  });

  it('refuses a missing file and one that is too large', async () => {
    const id = await newModel();
    expect((await http().post(`/vehicles/${id}/image`).set(authed(adminToken))).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    expect((await upload(id, adminToken, big)).status).toBe(413);
  });

  it('is for inventory staff and administrators only', async () => {
    const id = await newModel();
    expect((await http().post(`/vehicles/${id}/image`).attach('file', PNG, 'a.png')).status).toBe(401);
    expect((await upload(id, customerToken, PNG)).status).toBe(403);
    expect((await upload(id, orderToken, PNG)).status).toBe(403);
    expect((await http().delete(`/vehicles/${id}/image`).set(authed(customerToken))).status).toBe(403);
    expect((await upload(randomUUID(), adminToken, PNG)).status).toBe(404);
  });

  it('replaces a photo and removes the old file', async () => {
    const id = await newModel();
    const first = (await upload(id, adminToken, PNG)).body.imageUrl as string;
    const second = (await upload(id, adminToken, JPEG)).body.imageUrl as string;
    expect(second).not.toBe(first);
    expect((await http().get(first)).status).toBe(404);
    expect((await http().get(second)).status).toBe(200);
    expect(existsSync(join(uploadDir(), fileName(first)))).toBe(false);
  });

  it('clears the photo, and deleting the model removes its file', async () => {
    const id = await newModel();
    const url = (await upload(id, adminToken, PNG)).body.imageUrl as string;
    const cleared = await http().delete(`/vehicles/${id}/image`).set(authed(inventoryToken));
    expect(cleared.status).toBe(200);
    expect(cleared.body.imageUrl).toBeNull();
    expect((await http().get(url)).status).toBe(404);

    const url2 = (await upload(id, adminToken, PNG)).body.imageUrl as string;
    expect((await http().delete(`/vehicles/${id}`).set(authed(adminToken))).status).toBe(200);
    expect(existsSync(join(uploadDir(), fileName(url2)))).toBe(false);
  });

  it('only serves files it generated itself', async () => {
    for (const path of ['/uploads/vehicles/secret.txt', '/uploads/vehicles/..%2F..%2Fpackage.json', '/uploads/vehicles/%2e%2e%2fenv', `/uploads/vehicles/${randomUUID()}.png`, `/uploads/vehicles/${randomUUID()}.svg`]) {
      const res = await http().get(path);
      expect([path, res.status]).toEqual([path, 404]);
    }
  });
});
