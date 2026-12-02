import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { effectivePrice } from '../src/catalog/pricing';
import { createTestApp } from './create-test-app';
import { placeCheckout } from './checkout-helper';

/** Sale prices: entered by staff, validated, and used by checkout (decided by the server, in exact decimals). */
describe('Sale prices (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  let staff: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const authed = () => ({ Authorization: `Bearer ${staff}` });

  async function user(label: string, roleName: RoleName) {
    const email = `sale-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    const existing = await prisma.role.findUnique({ where: { name: roleName } });
    const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
    if (!existing) createdRoles.push(roleName);
    await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    return res.body.accessToken as string;
  }

  const create = (extra: Record<string, unknown>) =>
    http()
      .post('/products')
      .set(authed())
      .send({ sku: `SP-${run}-${seq++}`, price: 100, stock: 50, images: ['/uploads/parts/sale.png'], translations: [{ locale: 'ar', name: `قطعة خصم ${run}` }, { locale: 'en', name: `Sale part ${run}` }], ...extra });
  const make = async (extra: Record<string, unknown> = {}) => {
    const res = await create(extra);
    expect(res.status).toBe(201);
    productIds.push(res.body.id);
    return res.body.id as string;
  };
  const patch = (id: string, body: Record<string, unknown>) => http().patch(`/products/${id}`).set(authed()).send(body);
  const stored = (id: string) => prisma.product.findUniqueOrThrow({ where: { id } });

  async function buy(productId: string, quantity: number) {
    const sid = (await http().post('/cart/session')).body.sessionId as string;
    sessionIds.push(sid);
    await http().post('/cart/items').set('x-session-id', sid).send({ productId, quantity });
    const res = await placeCheckout(app.getHttpServer(), { 'x-session-id': sid }, { guestName: 'Sale Buyer', guestPhone: '01011112222' });
    expect(res.status).toBe(201);
    return prisma.order.findUniqueOrThrow({ where: { id: res.body.id }, include: { items: true, payments: true } });
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staff = await user('staff', 'INVENTORY_MANAGER');
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { items: { some: { productId: { in: productIds } } } } });
    await prisma.notification.deleteMany({ where: { type: 'ORDER_CREATED', userId: null, createdAt: { gte: new Date(Date.now() - 3_600_000) }, body: { startsWith: 'ORD-' } } });
    await prisma.cart.deleteMany({ where: { sessionId: { in: sessionIds } } });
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

  describe('entering a sale price', () => {
    it('accepts one below the price and shows it on the public part', async () => {
      const id = await make({ salePrice: 80 });
      expect(Number((await http().get(`/products/${id}`)).body.salePrice)).toBe(80);
    });

    it.each([
      ['equal to the price', 100],
      ['above the price', 150],
      ['zero', 0],
      ['negative', -5],
      ['more than two decimals', 79.999],
      ['text', 'cheap'],
    ])('refuses a sale price that is %s', async (_label, salePrice) => {
      expect((await create({ salePrice })).status).toBe(400);
    });

    it('checks the sale price against the price that will be in force when only one of them changes', async () => {
      const id = await make({ salePrice: 80 });
      expect((await patch(id, { price: 70 })).status).toBe(400); // price would drop below the sale price
      expect((await patch(id, { salePrice: 120 })).status).toBe(400);
      expect(Number((await stored(id)).price)).toBe(100);
      expect(Number((await stored(id)).salePrice)).toBe(80);
      expect((await patch(id, { price: 90, salePrice: 60 })).status).toBe(200);
      expect((await patch(id, { price: 200 })).status).toBe(200); // the sale price stays valid
    });

    it('removes the sale price with null, and leaves it alone when it is not mentioned', async () => {
      const id = await make({ salePrice: 80 });
      expect((await patch(id, { brand: 'Acme' })).status).toBe(200);
      expect(Number((await stored(id)).salePrice)).toBe(80);
      expect((await patch(id, { salePrice: null })).status).toBe(200);
      expect((await stored(id)).salePrice).toBeNull();
    });

    it('does not block an unrelated edit of a part whose stored sale price is no longer valid', async () => {
      const id = await make();
      await prisma.product.update({ where: { id }, data: { salePrice: 500 } }); // older data, above the price
      expect((await patch(id, { brand: 'Acme' })).status).toBe(200);
    });
  });

  describe('checkout', () => {
    it('charges the sale price, with exact decimals, and keeps it on the order', async () => {
      const id = await make({ price: 5, salePrice: 1.1 });
      const order = await buy(id, 3);
      expect(order.subtotal.toString()).toBe('3.3'); // 1.1 x 3: floating point would give 3.3000000000000003
      expect(order.total.toString()).toBe('3.3');
      expect(order.items[0].unitPrice.toString()).toBe('1.1');
      expect(order.items[0].subtotal.toString()).toBe('3.3');
      expect(order.payments[0].amount.toString()).toBe('3.3');
    });

    it('charges the normal price when there is no sale price', async () => {
      const order = await buy(await make({ price: 12.5 }), 2);
      expect(order.total.toString()).toBe('25');
    });

    it('ignores a stored sale price that is not below the price', async () => {
      const id = await make({ price: 40 });
      await prisma.product.update({ where: { id }, data: { salePrice: 0 } });
      expect((await buy(id, 1)).total.toString()).toBe('40');
      await prisma.product.update({ where: { id }, data: { salePrice: 90 } });
      expect((await buy(id, 1)).total.toString()).toBe('40');
    });

    it('does not change an existing order when the sale price changes later', async () => {
      const id = await make({ price: 100, salePrice: 60 });
      const order = await buy(id, 1);
      await patch(id, { salePrice: 10 });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).total.toString()).toBe('60');
      expect((await buy(id, 1)).total.toString()).toBe('10');
    });

    it('lets the confirmation and tracking show what was charged', async () => {
      const id = await make({ price: 100, salePrice: 75 });
      const order = await buy(id, 2);
      const track = await http().post('/orders/track').send({ orderNumber: order.orderNumber, phone: '01011112222' });
      expect(Number(track.body.total)).toBe(150);
    });
  });

  describe('importing from CSV', () => {
    const csv = (rows: Record<string, unknown>[]) => http().post('/products/import').set(authed()).send({ rows });

    it('reads a salePrice column, refuses a bad one on its own row, and keeps the current one when the cell is blank', async () => {
      const sku = `SP-${run}-csv`;
      const res = await csv([
        { sku, nameAr: 'اسم', nameEn: 'Imported sale', price: '100', salePrice: '70' },
        { sku: `${sku}-bad`, nameAr: 'اسم', nameEn: 'Bad sale', price: '100', salePrice: '150' },
        { sku: `${sku}-zero`, nameAr: 'اسم', nameEn: 'Zero sale', price: '100', salePrice: '0' },
      ]);
      expect(res.status).toBe(201);
      expect(res.body.results.map((r: { status: string }) => r.status)).toEqual(['created', 'error', 'error']);
      expect(res.body.results[1].errors.join(' ')).toMatch(/salePrice/);
      const created = await prisma.product.findUniqueOrThrow({ where: { sku } });
      productIds.push(created.id);
      expect(Number(created.salePrice)).toBe(70);

      const again = await csv([{ sku, price: '110' }]);
      expect(again.body.results[0].status).toBe('updated');
      const after = await stored(created.id);
      expect(Number(after.price)).toBe(110);
      expect(Number(after.salePrice)).toBe(70); // blank cell: left alone
    });
  });

  describe('effectivePrice', () => {
    it('uses the sale price only when it is above zero and below the price', () => {
      expect(effectivePrice(100, 80).toString()).toBe('80');
      expect(effectivePrice(100, null).toString()).toBe('100');
      expect(effectivePrice(100, undefined).toString()).toBe('100');
      expect(effectivePrice(100, 100).toString()).toBe('100');
      expect(effectivePrice(100, 0).toString()).toBe('100');
      expect(effectivePrice('99.90', '0.10').toString()).toBe('0.1');
    });
  });
});
