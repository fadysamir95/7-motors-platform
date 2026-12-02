import { randomUUID } from 'crypto';
import { existsSync } from 'fs';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { MAX_IMAGE_BYTES, uploadDirFor } from '../src/vehicles/vehicle-images';
import { createTestApp } from './create-test-app';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

/** Staff upload photos for spare parts: what is accepted, how a part uses them and how unused files are cleaned up. */
describe('Part photos (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  let inventoryToken: string;
  let adminToken: string;
  let orderToken: string;
  let customerToken: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const fileName = (url: string) => url.split('/').pop() as string;
  const onDisk = (url: string) => existsSync(join(uploadDirFor('parts'), fileName(url)));
  const upload = (token: string, file: Buffer, filename = 'part.png', type = 'image/png') =>
    http().post('/admin/products/images').set(authed(token)).attach('file', file, { filename, contentType: type });

  async function user(label: string, roleName?: RoleName) {
    const email = `pimg-${run}-${label}@example.test`;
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

  const newPart = async (images: string[]) => {
    const res = await http()
      .post('/products')
      .set(authed(inventoryToken))
      .send({ sku: `PI-${run}-${seq++}`, price: 10, stock: 5, translations: [{ locale: 'ar', name: `قطعة صور ${run}` }, { locale: 'en', name: `Photo part ${run}` }], images });
    expect(res.status).toBe(201);
    productIds.push(res.body.id);
    return res.body.id as string;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
    adminToken = await user('admin', 'ADMIN');
    orderToken = await user('order', 'ORDER_MANAGER');
    customerToken = await user('customer');
  });

  afterAll(async () => {
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('stores a photo and serves it publicly with the right headers', async () => {
    const res = await upload(inventoryToken, PNG);
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/^\/uploads\/parts\/[0-9a-f-]{36}\.png$/);
    const served = await http().get(res.body.url);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect(served.headers['x-content-type-options']).toBe('nosniff');
    expect(served.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(Buffer.compare(served.body, PNG)).toBe(0);
  });

  it('accepts PNG, JPEG and WebP, deciding the type from the bytes', async () => {
    expect((await upload(adminToken, JPEG, 'x.bin', 'application/octet-stream')).body.url).toMatch(/\.jpg$/);
    expect((await upload(adminToken, WEBP, 'x.bin', 'application/octet-stream')).body.url).toMatch(/\.webp$/);
  });

  it('refuses anything else, whatever its name or declared type, and refuses a missing or oversized file', async () => {
    for (const [label, body, name, type] of [
      ['html as png', Buffer.from('<html><script>alert(1)</script></html>'), 'a.png', 'image/png'],
      ['svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'a.svg', 'image/svg+xml'],
      ['gif', Buffer.from('GIF89a......'), 'a.gif', 'image/gif'],
      ['empty', Buffer.alloc(0), 'a.png', 'image/png'],
    ] as const) {
      expect([label, (await upload(inventoryToken, body, name, type)).status]).toEqual([label, 400]);
    }
    expect((await http().post('/admin/products/images').set(authed(inventoryToken))).status).toBe(400);
    expect((await upload(inventoryToken, Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]))).status).toBe(413);
  });

  it('is for inventory staff and administrators only', async () => {
    expect((await http().post('/admin/products/images').attach('file', PNG, 'a.png')).status).toBe(401);
    expect((await upload(customerToken, PNG)).status).toBe(403);
    expect((await upload(orderToken, PNG)).status).toBe(403);
  });

  it('shows the photo on the part once its address is saved with it', async () => {
    const { url } = (await upload(inventoryToken, PNG)).body;
    const id = await newPart([url]);
    const pub = await http().get(`/products/${id}`);
    expect(pub.body.images.map((i: { url: string }) => i.url)).toEqual([url]);
    expect((await http().get(url)).status).toBe(200);
  });

  it('deletes a photo from disk when it is taken off the part, but keeps one another part still uses', async () => {
    const a = (await upload(inventoryToken, PNG)).body.url as string;
    const b = (await upload(inventoryToken, JPEG)).body.url as string;
    const shared = (await upload(inventoryToken, WEBP)).body.url as string;
    const first = await newPart([a, b, shared]);
    await newPart([shared]); // a second part shows the same photo

    // keep a, drop b and the shared one
    const res = await http().patch(`/products/${first}`).set(authed(inventoryToken)).send({ images: [a] });
    expect(res.status).toBe(200);
    expect(onDisk(a)).toBe(true);
    expect(onDisk(b)).toBe(false);
    expect((await http().get(b)).status).toBe(404);
    expect(onDisk(shared)).toBe(true); // still used by the other part
  });

  it('never deletes links to other sites or files it did not make', async () => {
    const id = await newPart(['https://example.test/photo.jpg', '/images/own-static.png']);
    const res = await http().patch(`/products/${id}`).set(authed(inventoryToken)).send({ images: ['/images/other-static.png'] });
    expect(res.status).toBe(200);
    expect((await http().get(`/products/${id}`)).body.images.map((i: { url: string }) => i.url)).toEqual(['/images/other-static.png']);
  });

  it('leaves the photos alone when a part is changed without touching its images, and when it is deleted', async () => {
    const { url } = (await upload(inventoryToken, PNG)).body;
    const id = await newPart([url]);
    expect((await http().patch(`/products/${id}`).set(authed(inventoryToken)).send({ price: 12 })).status).toBe(200);
    expect(onDisk(url)).toBe(true);
    expect((await http().delete(`/products/${id}`).set(authed(adminToken))).status).toBe(200);
    expect(onDisk(url)).toBe(true); // kept on purpose: the audit snapshot of a deleted part is meant to allow restoring it
  });

  it('serves only files it generated itself', async () => {
    for (const path of ['/uploads/parts/secret.txt', '/uploads/parts/..%2F..%2Fpackage.json', `/uploads/parts/${randomUUID()}.png`, `/uploads/parts/${randomUUID()}.svg`]) {
      expect([path, (await http().get(path)).status]).toEqual([path, 404]);
    }
  });
});
