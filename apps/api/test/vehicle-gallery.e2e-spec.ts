import { randomUUID } from 'crypto';
import { existsSync } from 'fs';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { uploadDir } from '../src/vehicles/vehicle-images';
import { createTestApp } from './create-test-app';
import { PNG, uploadVehiclePhoto, versionExtras } from './vehicle-helper';

const onDisk = (url: string) => existsSync(join(uploadDir(), url.split('/').pop() as string));

/** A vehicle version: production years and exactly five photos (front, rear, side, interior, dashboard). */
describe('Vehicle version years and gallery (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const modelIds: string[] = [];
  let adminToken: string;
  let inventoryToken: string;
  let customerToken: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const server = () => app.getHttpServer();
  const count = () => prisma.vehicleModel.count({ where: { slug: { startsWith: `vg-${run}` } } });

  async function user(label: string, roleName?: RoleName) {
    const email = `vg-${run}-${label}@example.test`;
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

  /** Creates a version through the API with the given overrides; remembers it for cleanup. */
  async function make(over: Record<string, unknown> = {}, token = adminToken) {
    const extras = await versionExtras(server(), adminToken, { yearFrom: 2008, yearTo: 2016 });
    const res = await http().post('/vehicles').set(authed(token)).send({ slug: `vg-${run}-${seq}`, name: `VG ${run} ${seq++}`, ...extras, ...over });
    if (res.body?.id) modelIds.push(res.body.id);
    return res;
  }
  const patch = (id: string, body: Record<string, unknown>) => http().patch(`/vehicles/${id}`).set(authed(adminToken)).send(body);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    adminToken = await user('admin', 'ADMIN');
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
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

  describe('photo upload', () => {
    it('stores a photo and answers its address; staff only; the type comes from the bytes', async () => {
      const url = await uploadVehiclePhoto(server(), inventoryToken);
      expect(url).toMatch(/^\/uploads\/vehicles\/[0-9a-f-]{36}\.png$/);
      expect(onDisk(url)).toBe(true);
      expect((await http().get(url)).status).toBe(200);
      const notImage = await http().post('/vehicles/images').set(authed(adminToken)).attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'a.png', contentType: 'image/png' });
      expect(notImage.status).toBe(400);
      expect((await http().post('/vehicles/images').set(authed(adminToken))).status).toBe(400);
      expect((await http().post('/vehicles/images').attach('file', PNG, 'a.png')).status).toBe(401);
      expect((await http().post('/vehicles/images').set(authed(customerToken)).attach('file', PNG, 'a.png')).status).toBe(403);
    });
  });

  describe('creating a version', () => {
    it('saves the years and the five photos in order; the first is the primary one', async () => {
      const res = await make();
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ yearFrom: 2008, yearTo: 2016 });
      expect(res.body.images).toHaveLength(5);
      expect(res.body.images.map((i: { position: number }) => i.position)).toEqual([0, 1, 2, 3, 4]);
      expect(res.body.imageUrl).toBe(res.body.images[0].url);
      const detail = (await http().get(`/vehicles/${res.body.id}`)).body;
      expect(detail.images.map((i: { url: string }) => i.url)).toEqual(res.body.images.map((i: { url: string }) => i.url));
      const listed = (await http().get('/vehicles')).body.find((m: { id: string }) => m.id === res.body.id);
      expect(listed).toMatchObject({ yearFrom: 2008, yearTo: 2016, imageUrl: res.body.images[0].url });
    });

    it('leaves the last year empty when the version is still produced', async () => {
      const extras = await versionExtras(server(), adminToken, { yearFrom: 2020 });
      const res = await make({ ...extras, yearTo: undefined });
      expect(res.status).toBe(201);
      expect(res.body.yearTo).toBeNull();
    });

    it('refuses anything but exactly five distinct uploaded photos, and saves nothing', async () => {
      const before = await count();
      const five = (await versionExtras(server(), adminToken)).images;
      const extra = await uploadVehiclePhoto(server(), adminToken);
      const ghost = '/uploads/vehicles/00000000-0000-4000-8000-000000000000.png';
      const cases: [string, unknown][] = [
        ['four photos', five.slice(0, 4)],
        ['six photos', [...five, extra]],
        ['no photos', []],
        ['the same photo twice', [five[0], five[0], five[2], five[3], five[4]]],
        ['an outside link', [...five.slice(0, 4), 'https://example.com/a.png']],
        ['a path that is not an upload', [...five.slice(0, 4), '/uploads/parts/00000000-0000-4000-8000-000000000001.png']],
        ['a photo that was never uploaded', [...five.slice(0, 4), ghost]],
        ['not a list', 'x'],
      ];
      for (const [label, images] of cases) {
        const res = await make({ images });
        expect([label, res.status]).toEqual([label, 400]);
      }
      const missing = await http().post('/vehicles').set(authed(adminToken)).send({ slug: `vg-${run}-nopics`, name: 'No pics', yearFrom: 2010 });
      expect(missing.status).toBe(400);
      expect(await count()).toBe(before);
    });

    it('validates the years', async () => {
      const next = new Date().getFullYear() + 1;
      const before = await count();
      const cases: [string, Record<string, unknown>][] = [
        ['a first year after the last', { yearFrom: 2016, yearTo: 2008 }],
        ['a first year that is too old', { yearFrom: 1800 }],
        ['a first year in the far future', { yearFrom: next + 5 }],
        ['a last year in the far future', { yearFrom: 2010, yearTo: next + 5 }],
        ['a decimal year', { yearFrom: 2010.5 }],
        ['a text year', { yearFrom: 'abc' }],
        ['no first year', { yearFrom: undefined }],
      ];
      for (const [label, over] of cases) {
        const res = await make(over);
        expect([label, res.status]).toEqual([label, 400]);
      }
      expect((await make({ yearFrom: 2016, yearTo: 2016 })).status).toBe(201); // a single year is fine
      expect(await count()).toBe(before + 1);
    });

    it('is for staff only', async () => {
      expect((await make({}, customerToken)).status).toBe(403);
      expect((await make({}, inventoryToken)).status).toBe(201);
    });
  });

  describe('editing a version', () => {
    it('reorders the photos (the first becomes the primary one) and replaces one, deleting the file that is no longer used', async () => {
      const created = (await make()).body;
      const urls: string[] = created.images.map((i: { url: string }) => i.url);
      const reordered = [urls[2], urls[0], urls[1], urls[3], urls[4]];
      const a = await patch(created.id, { images: reordered });
      expect(a.status).toBe(200);
      expect(a.body.images.map((i: { url: string }) => i.url)).toEqual(reordered);
      expect(a.body.imageUrl).toBe(urls[2]);
      expect(urls.every(onDisk)).toBe(true);

      const fresh = await uploadVehiclePhoto(server(), adminToken);
      const b = await patch(created.id, { images: [urls[2], urls[0], urls[1], urls[3], fresh] });
      expect(b.status).toBe(200);
      expect(b.body.images[4].url).toBe(fresh);
      expect(onDisk(urls[4])).toBe(false);
      expect(onDisk(fresh)).toBe(true);
    });

    it('refuses a gallery that is not exactly five photos, and keeps the old one', async () => {
      const created = (await make()).body;
      const urls: string[] = created.images.map((i: { url: string }) => i.url);
      expect((await patch(created.id, { images: urls.slice(0, 4) })).status).toBe(400);
      expect((await patch(created.id, { images: [...urls, await uploadVehiclePhoto(server(), adminToken)] })).status).toBe(400);
      expect((await patch(created.id, { images: [] })).status).toBe(400);
      expect((await http().get(`/vehicles/${created.id}`)).body.images.map((i: { url: string }) => i.url)).toEqual(urls);
    });

    it('checks the years as they will be after the change; null means still produced; other edits keep the gallery', async () => {
      const created = (await make({ yearFrom: 2008, yearTo: 2016 })).body;
      expect((await patch(created.id, { yearTo: 2005 })).status).toBe(400); // before the saved first year
      expect((await patch(created.id, { yearFrom: 2020 })).status).toBe(400); // after the saved last year
      expect((await http().get(`/vehicles/${created.id}`)).body).toMatchObject({ yearFrom: 2008, yearTo: 2016 });
      const open = await patch(created.id, { yearTo: null });
      expect(open.status).toBe(200);
      expect(open.body.yearTo).toBeNull();
      const renamed = await patch(created.id, { name: `Renamed ${run}`, isActive: false });
      expect(renamed.body).toMatchObject({ name: `Renamed ${run}`, isActive: false, yearFrom: 2008 });
      expect(renamed.body.images).toHaveLength(5);
      expect(renamed.body.imageUrl).toBe(created.images[0].url);
    });

    it('an older version without a gallery can still be renamed or hidden', async () => {
      const old = await prisma.vehicleModel.create({ data: { name: `Old ${run}`, slug: `vg-${run}-old` } });
      modelIds.push(old.id);
      const res = await patch(old.id, { isActive: false });
      expect(res.status).toBe(200);
      expect(res.body.images).toEqual([]);
    });

    it('the single-photo calls stop once a gallery exists', async () => {
      const created = (await make()).body;
      expect((await http().post(`/vehicles/${created.id}/image`).set(authed(adminToken)).attach('file', PNG, 'a.png')).status).toBe(409);
      expect((await http().delete(`/vehicles/${created.id}/image`).set(authed(adminToken))).status).toBe(409);
    });
  });

  describe('storefront data and deletion', () => {
    it('the parent lists its versions with their primary photo and years, which the cards show', async () => {
      const parent = (await make({ parentId: undefined })).body;
      const child = (await make({ parentId: parent.id, yearFrom: 2008, yearTo: 2016 })).body;
      const detail = (await http().get(`/vehicles/${parent.id}`)).body;
      expect(detail.children).toHaveLength(1);
      expect(detail.children[0]).toMatchObject({ id: child.id, yearFrom: 2008, yearTo: 2016, imageUrl: child.images[0].url });
    });

    it('deleting a version removes its gallery rows and files', async () => {
      const created = (await make()).body;
      const urls: string[] = created.images.map((i: { url: string }) => i.url);
      expect((await http().delete(`/vehicles/${created.id}`).set(authed(adminToken))).status).toBe(200);
      expect(await prisma.vehicleModelImage.count({ where: { modelId: created.id } })).toBe(0);
      expect(urls.some(onDisk)).toBe(false);
    });
  });
});
