import { randomBytes, randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';
import { placeCheckout } from './checkout-helper';

/** P0-6 regression tests: cart quantities are validated, and a guest cart is reachable only with the secret the server issued. */
describe('Cart (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  let productId: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const withSession = (sid: string) => ({ 'x-session-id': sid });

  const mint = async () => {
    const res = await http().post('/cart/session');
    expect(res.status).toBe(201);
    sessionIds.push(res.body.sessionId);
    return res.body.sessionId as string;
  };
  const add = (sid: string, body: Record<string, unknown>) => http().post('/cart/items').set(withSession(sid)).send(body);
  const lines = async (sid: string) => (await http().get('/cart').set(withSession(sid))).body.items as { id: string; productId: string; quantity: number }[];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    productId = (await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10, inventory: { create: { stock: 500 } } } })).id;
    productIds.push(productId);
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.cart.deleteMany({ where: { OR: [{ sessionId: { in: sessionIds } }, { userId: { in: ids } }] } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  describe('guest sessions', () => {
    it('are made by the server: long, random and different each time', async () => {
      const a = await mint();
      const b = await mint();
      expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(a).not.toBe(b);
      expect(await prisma.cart.count({ where: { sessionId: a } })).toBe(1);
    });

    it('cannot be invented by the client: an unknown or malformed id is refused and no cart is created', async () => {
      const invented = randomBytes(32).toString('base64url'); // right shape, never issued
      for (const sid of [invented, 'abc', 'x'.repeat(200), 'has spaces and symbols!!!!!!!!!!!!!!!!!!!!!!!!!!!']) {
        expect([sid.slice(0, 12), (await add(sid, { productId, quantity: 1 })).status]).toEqual([sid.slice(0, 12), 400]);
        expect((await http().get('/cart').set(withSession(sid))).status).toBe(400);
      }
      expect(await prisma.cart.count({ where: { sessionId: invented } })).toBe(0);
    });

    it('are no longer read from the URL', async () => {
      const sid = await mint();
      await add(sid, { productId, quantity: 1 });
      expect((await http().get(`/cart?sessionId=${sid}`)).status).toBe(400); // no header: nothing identifies the caller
      expect((await http().post(`/cart/items?sessionId=${sid}`).send({ productId, quantity: 1 })).status).toBe(400);
      expect(await lines(sid)).toHaveLength(1);
      expect((await lines(sid))[0].quantity).toBe(1);
    });

    it('keep one guest out of another guest\'s cart', async () => {
      const a = await mint();
      const b = await mint();
      await add(a, { productId, quantity: 2 });
      const itemId = (await lines(a))[0].id;
      expect(await lines(b)).toHaveLength(0);
      expect((await http().patch(`/cart/items/${itemId}`).set(withSession(b)).send({ quantity: 9 })).status).toBe(404);
      expect((await http().delete(`/cart/items/${itemId}`).set(withSession(b))).status).toBe(404);
      expect((await lines(a))[0].quantity).toBe(2);
    });
  });

  describe('quantities', () => {
    it.each([
      ['negative', -3],
      ['zero', 0],
      ['fractional', 1.5],
      ['huge', 100000],
      ['a string', '5'],
      ['null', null],
      ['not a number', 'abc'],
    ])('refuses %s when adding', async (_label, quantity) => {
      const sid = await mint();
      expect((await add(sid, { productId, quantity })).status).toBe(400);
      expect(await lines(sid)).toHaveLength(0);
    });

    it('defaults to 1 when none is sent, and refuses a malformed product id', async () => {
      const sid = await mint();
      expect((await add(sid, { productId })).status).toBe(201);
      expect((await lines(sid))[0].quantity).toBe(1);
      expect((await add(sid, { productId: 'nope', quantity: 1 })).status).toBe(400);
      expect((await add(sid, { productId, quantity: 1, extra: true })).status).toBe(400);
    });

    it('holds a merged line at 99 and merges concurrent adds without losing any', async () => {
      const sid = await mint();
      await add(sid, { productId, quantity: 60 });
      await add(sid, { productId, quantity: 60 });
      expect((await lines(sid))[0].quantity).toBe(99);

      const other = await mint();
      const results = await Promise.all(Array.from({ length: 10 }, () => add(other, { productId, quantity: 2 })));
      expect(results.every((r) => r.status === 201)).toBe(true);
      expect((await lines(other))[0].quantity).toBe(20);
    });

    it('validates updates: 0 removes the line, anything else out of range is refused', async () => {
      const sid = await mint();
      await add(sid, { productId, quantity: 5 });
      const id = (await lines(sid))[0].id;
      for (const quantity of [-1, 1.2, 100, '3', null]) {
        expect([quantity, (await http().patch(`/cart/items/${id}`).set(withSession(sid)).send({ quantity })).status]).toEqual([quantity, 400]);
      }
      expect((await http().patch(`/cart/items/${id}`).set(withSession(sid)).send({})).status).toBe(400);
      expect((await http().patch('/cart/items/not-a-uuid').set(withSession(sid)).send({ quantity: 1 })).status).toBe(400);
      expect((await lines(sid))[0].quantity).toBe(5);
      expect((await http().patch(`/cart/items/${id}`).set(withSession(sid)).send({ quantity: 7 })).status).toBe(200);
      expect((await lines(sid))[0].quantity).toBe(7);
      expect((await http().patch(`/cart/items/${id}`).set(withSession(sid)).send({ quantity: 0 })).status).toBe(200);
      expect(await lines(sid)).toHaveLength(0);
    });

    it('only accepts parts that are on sale', async () => {
      const hidden = await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10, isPublished: false, inventory: { create: { stock: 5 } } } });
      const inactive = await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10, isActive: false, inventory: { create: { stock: 5 } } } });
      productIds.push(hidden.id, inactive.id);
      const sid = await mint();
      expect((await add(sid, { productId: hidden.id, quantity: 1 })).status).toBe(404);
      expect((await add(sid, { productId: inactive.id, quantity: 1 })).status).toBe(404);
      expect((await add(sid, { productId: randomUUID(), quantity: 1 })).status).toBe(404);
      expect(await lines(sid)).toHaveLength(0);
    });
  });

  describe('a part with nothing available', () => {
    it('cannot be added: stock 0, everything reserved, or no inventory row answer 409 OUT_OF_STOCK and the cart stays empty', async () => {
      const zero = await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10, inventory: { create: { stock: 0 } } } });
      const held = await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10, inventory: { create: { stock: 3, reserved: 3 } } } });
      const none = await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10 } });
      const last = await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10, inventory: { create: { stock: 4, reserved: 3 } } } });
      productIds.push(zero.id, held.id, none.id, last.id);
      const sid = await mint();
      for (const p of [zero, held, none]) {
        const res = await add(sid, { productId: p.id, quantity: 1 });
        expect(res.status).toBe(409);
        expect(res.body.code).toBe('OUT_OF_STOCK');
      }
      expect(await lines(sid)).toHaveLength(0);
      // One unit still available: allowed.
      expect((await add(sid, { productId: last.id, quantity: 1 })).status).toBe(201);
    });
  });

  describe('signed-in carts', () => {
    it('belong to the account and ignore any session header', async () => {
      const email = `cart-${run}@example.test`;
      emails.push(email);
      const token = (await http().post('/auth/register').send({ email, password: PASSWORD })).body.accessToken as string;
      const guest = await mint();
      await add(guest, { productId, quantity: 4 });

      const mine = await http().post('/cart/items').set('Authorization', `Bearer ${token}`).set(withSession(guest)).send({ productId, quantity: 1 });
      expect(mine.status).toBe(201);
      const cart = await http().get('/cart').set('Authorization', `Bearer ${token}`).set(withSession(guest));
      expect(cart.body.items).toHaveLength(1);
      expect(cart.body.items[0].quantity).toBe(1); // not the guest's 4
      expect((await lines(guest))[0].quantity).toBe(4);
    });
  });

  describe('merging a guest cart at sign-in', () => {
    const register = async (tag: string) => {
      const email = `cart-merge-${tag}-${run}@example.test`;
      emails.push(email);
      return (await http().post('/auth/register').send({ email, password: PASSWORD })).body.accessToken as string;
    };
    const merge = (token: string | undefined, sid?: string) => {
      let req = http().post('/cart/merge');
      if (token) req = req.set('Authorization', `Bearer ${token}`);
      if (sid) req = req.set(withSession(sid));
      return req;
    };
    const mineLines = async (token: string) => (await http().get('/cart').set('Authorization', `Bearer ${token}`)).body.items as { productId: string; quantity: number }[];
    const newProduct = async () => {
      const p = await prisma.product.create({ data: { sku: `CT-${run}-${seq++}`, price: 10, inventory: { create: { stock: 500 } } } });
      productIds.push(p.id);
      return p.id;
    };

    it('needs a signed-in account', async () => {
      const sid = await mint();
      await add(sid, { productId, quantity: 1 });
      expect((await merge(undefined, sid)).status).toBe(401);
      expect(await lines(sid)).toHaveLength(1);
    });

    it('moves the guest lines into the account, adds quantities of the same part, and removes the guest cart', async () => {
      const token = await register('a');
      const other = await newProduct();
      const sid = await mint();
      await add(sid, { productId, quantity: 4 });
      await add(sid, { productId: other, quantity: 2 });
      await http().post('/cart/items').set('Authorization', `Bearer ${token}`).send({ productId, quantity: 1 });

      const res = await merge(token, sid);
      expect(res.status).toBe(201);
      expect(res.body.merged).toBe(2);
      const mine = await mineLines(token);
      expect(mine).toHaveLength(2);
      expect(mine.find((l) => l.productId === productId)?.quantity).toBe(5);
      expect(mine.find((l) => l.productId === other)?.quantity).toBe(2);
      expect(await prisma.cart.count({ where: { sessionId: sid } })).toBe(0);
    });

    it('holds a merged line at 99', async () => {
      const token = await register('cap');
      const sid = await mint();
      await add(sid, { productId, quantity: 70 });
      await http().post('/cart/items').set('Authorization', `Bearer ${token}`).send({ productId, quantity: 70 });
      await merge(token, sid);
      expect((await mineLines(token))[0].quantity).toBe(99);
    });

    it('leaves out a part that is no longer on sale', async () => {
      const token = await register('hidden');
      const gone = await newProduct();
      const sid = await mint();
      await add(sid, { productId: gone, quantity: 1 });
      await add(sid, { productId, quantity: 1 });
      await prisma.product.update({ where: { id: gone }, data: { isPublished: false } });
      const res = await merge(token, sid);
      expect(res.body.merged).toBe(1);
      expect((await mineLines(token)).map((l) => l.productId)).toEqual([productId]);
    });

    it('does nothing for an unknown session and refuses a malformed one', async () => {
      const token = await register('unknown');
      const res = await merge(token, randomBytes(32).toString('base64url'));
      expect([res.status, res.body.merged]).toEqual([201, 0]);
      expect((await merge(token, 'abc')).status).toBe(400);
      expect((await merge(token)).status).toBe(400);
      expect(await mineLines(token)).toHaveLength(0);
    });

    it('adds the guest lines only once when called twice at the same time', async () => {
      const token = await register('race');
      const sid = await mint();
      await add(sid, { productId, quantity: 3 });
      const results = await Promise.all([merge(token, sid), merge(token, sid), merge(token, sid)]);
      expect(results.every((r) => r.status === 201)).toBe(true);
      expect(results.map((r) => r.body.merged).sort()).toEqual([0, 0, 1]);
      expect((await mineLines(token))[0].quantity).toBe(3);
    });
  });

  describe('checkout', () => {
    const body = { paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', guestName: 'Guest', guestPhone: '01000000000' };

    it('refuses a guest checkout with no session instead of picking up someone else\'s cart', async () => {
      const sid = await mint();
      await add(sid, { productId, quantity: 1 });
      const res = await http().post('/orders/checkout').send(body);
      expect(res.status).toBe(400);
      expect(await lines(sid)).toHaveLength(1); // the other guest's cart is untouched
    });

    it('does not read the session from the body or the URL', async () => {
      const sid = await mint();
      await add(sid, { productId, quantity: 1 });
      expect((await http().post('/orders/checkout').send({ ...body, sessionId: sid })).status).toBe(400); // unknown field
      expect((await http().post(`/orders/checkout?sessionId=${sid}`).send(body)).status).toBe(400);
      expect(await lines(sid)).toHaveLength(1);
    });

    it('works with the header', async () => {
      const sid = await mint();
      await add(sid, { productId, quantity: 2 });
      const res = await placeCheckout(app.getHttpServer(), withSession(sid));
      expect(res.status).toBe(201);
      expect(await lines(sid)).toHaveLength(0);
      await prisma.order.deleteMany({ where: { id: res.body.id } });
    });
  });
});
