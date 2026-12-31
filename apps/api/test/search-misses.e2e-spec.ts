import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

describe('searches that found nothing', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tag = 'zzmiss' + Date.now();
  const users: string[] = [];
  let productId = '';
  let modelId = '';

  const http = () => request(app.getHttpServer());
  const send = (body: Record<string, unknown>) => http().post('/products/search-misses').send(body);
  const rows = () => prisma.searchMiss.findMany({ where: { term: { contains: tag } } });

  async function tokenFor(role: RoleName) {
    const saved = await prisma.role.upsert({ where: { name: role }, update: {}, create: { name: role } });
    const user = await prisma.user.create({
      data: { email: tag + role + '@test.local', passwordHash: 'x', firstName: 'T', lastName: 'T', roles: { create: { roleId: saved.id } } },
    });
    users.push(user.id);
    return app.get(JwtService).sign({ sub: user.id });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    const model = await prisma.vehicleModel.create({ data: { name: 'Car ' + tag, slug: 'car-' + tag } });
    modelId = model.id;
    const product = await prisma.product.create({
      data: { sku: tag + '-SKU', price: 10, isActive: true, isPublished: true, translations: { create: { locale: 'ar', name: tag + 'found' } } },
    });
    productId = product.id;
  });

  afterAll(async () => {
    await prisma.searchMiss.deleteMany({ where: { term: { contains: tag } } });
    await prisma.productTranslation.deleteMany({ where: { productId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.vehicleModel.deleteMany({ where: { id: modelId } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('counts the same words once per car, also when sent at the same time', async () => {
    const q = tag + 'a';
    const results = await Promise.all([send({ q, modelId }), send({ q: '  ' + q.toUpperCase() + ' ', modelId }), send({ q, modelId })]);
    expect(results.map((r) => r.status)).toEqual([204, 204, 204]);
    await send({ q }).expect(204);
    const stored = (await rows()).filter((r) => r.term === q);
    expect(stored.map((r) => r.modelId + ':' + r.count).sort()).toEqual([':1', modelId + ':3'].sort());
  });

  it('stores nothing when the search does find a part', async () => {
    await send({ q: tag + 'found' }).expect(204);
    expect((await rows()).filter((r) => r.term === tag + 'found')).toHaveLength(0);
  });

  it('counts a part missing for this car when the car filter was on', async () => {
    await send({ q: tag + 'found', modelId, filtered: true }).expect(204);
    expect((await rows()).filter((r) => r.term === tag + 'found')).toHaveLength(1);
  });

  it('does not store a search holding a phone number or an e-mail', async () => {
    for (const q of [tag + ' 010 1234 5678', tag + ' +201012345678', tag + ' \u0660\u0661\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668', tag + '@mail.com']) {
      await send({ q }).expect(204);
    }
    expect((await rows()).filter((r) => /5678|mail|\u0665/.test(r.display))).toHaveLength(0);
  });

  it('refuses bad input', async () => {
    await send({ q: 'a' }).expect(400);
    await send({ q: 'x'.repeat(101) }).expect(400);
    await send({ q: tag, name: 'someone' }).expect(400);
  });

  it('reports the words to stock staff only, most searched first', async () => {
    await http().get('/admin/search-misses').expect(401);
    await http().get('/admin/search-misses').set('Authorization', 'Bearer ' + (await tokenFor('SERVICE_MANAGER'))).expect(403);
    const token = await tokenFor('INVENTORY_MANAGER');
    const res = await http().get('/admin/search-misses?days=7').set('Authorization', 'Bearer ' + token).expect(200);
    const mine = res.body.items.filter((i: { term: string }) => i.term.toLowerCase().includes(tag));
    expect(mine[0]).toMatchObject({ count: 4, vehicles: [{ name: 'Car ' + tag, count: 3 }] });
    await http().get('/admin/search-misses?days=8').set('Authorization', 'Bearer ' + token).expect(400);
  });
});
