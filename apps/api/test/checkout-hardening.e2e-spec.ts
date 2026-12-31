import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { OrdersService } from '../src/orders/orders.service';
import { createTestApp } from './create-test-app';
import { checkoutBody, placeCheckout } from './checkout-helper';

/** Checkout: server-side money, structured refusals, validation, idempotency, atomicity and pending shipping. */
describe('Checkout hardening (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  const sessionIds: string[] = [];
  let staffToken: string;
  let adminToken: string;
  let customerToken: string;
  let seq = 0;

  const http = () => request(app.getHttpServer());
  const server = () => app.getHttpServer();
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const sess = (sid: string) => ({ 'x-session-id': sid });

  async function user(label: string, roleName?: RoleName) {
    const email = `ch-${run}-${label}@example.test`;
    emails.push(email);
    const res = await http().post('/auth/register').send({ email, password: PASSWORD });
    if (roleName) {
      const existing = await prisma.role.findUnique({ where: { name: roleName } });
      const role = existing ?? (await prisma.role.create({ data: { name: roleName } }));
      if (!existing) createdRoles.push(roleName);
      await prisma.userRole.create({ data: { userId: res.body.user.id, roleId: role.id } });
    }
    return { token: res.body.accessToken as string, id: res.body.user.id as string };
  }

  async function product(price: number, stock: number) {
    const p = await prisma.product.create({ data: { sku: `CH-${run}-${seq++}`, price, inventory: { create: { stock } } } });
    productIds.push(p.id);
    return p.id;
  }

  async function guestCart(lines: [string, number][]) {
    const sid = (await http().post('/cart/session')).body.sessionId as string;
    sessionIds.push(sid);
    for (const [productId, quantity] of lines) expect((await http().post('/cart/items').set(sess(sid)).send({ productId, quantity })).status).toBe(201);
    return sid;
  }

  const inv = (productId: string) => prisma.inventory.findUniqueOrThrow({ where: { productId } });
  const ordersOf = (productId: string) => prisma.order.count({ where: { items: { some: { productId } } } });
  const cartLines = async (sid: string) => (await prisma.cart.findUniqueOrThrow({ where: { sessionId: sid }, include: { items: true } })).items.length;
  const createdOrderIds: string[] = [];
  const track = (res: request.Response) => {
    if (res.body?.id) createdOrderIds.push(res.body.id);
    return res;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staffToken = (await user('staff', 'ORDER_MANAGER')).token;
    adminToken = (await user('boss', 'ADMIN')).token;
    customerToken = (await user('customer')).token;
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { OR: [{ id: { in: createdOrderIds } }, { items: { some: { productId: { in: productIds } } } }] } });
    await prisma.cart.deleteMany({ where: { sessionId: { in: sessionIds } } });
    await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.cart.deleteMany({ where: { userId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  describe('what the customer must send', () => {
    let sid: string;
    let p: string;
    beforeAll(async () => {
      p = await product(100, 50);
      sid = await guestCart([[p, 1]]);
    });
    const post = async (over: Record<string, unknown>) => placeCheckout(server(), sess(sid), over);

    it.each([
      ['no name', { guestName: undefined }, 'guestName'],
      ['a blank name', { guestName: '   ' }, 'guestName'],
      ['a one-letter name', { guestName: 'A' }, 'guestName'],
      ['no phone', { guestPhone: undefined }, 'guestPhone'],
      ['a phone with letters', { guestPhone: '0101abc5678' }, 'guestPhone'],
      ['a phone that is too short', { guestPhone: '0101234' }, 'guestPhone'],
      ['a landline', { guestPhone: '0223456789' }, 'guestPhone'],
      ['a mobile prefix that does not exist', { guestPhone: '01312345678' }, 'guestPhone'],
      ['a delivery without an address', { fulfillmentMethod: 'DELIVERY' }, 'deliveryAddress'],
      ['a delivery with a one-word address', { fulfillmentMethod: 'DELIVERY', deliveryAddress: 'abc' }, 'deliveryAddress'],
      ['notes that are too long', { notes: 'x'.repeat(501) }, 'notes'],
      ['an idempotency key that is not a UUID', { idempotencyKey: 'abc' }, 'idempotencyKey'],
      ['no idempotency key', { idempotencyKey: undefined }, 'idempotencyKey'],
      ['no reviewed total', { expectedSubtotal: undefined }, 'expectedSubtotal'],
      ['a reviewed total that is not an amount', { expectedSubtotal: 'free' }, 'expectedSubtotal'],
    ])('refuses %s with a message that names the field', async (_label, over, field) => {
      const res = await post(over);
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body.message)).toContain(field);
      expect(await cartLines(sid)).toBe(1);
    });

    it('never accepts money from the browser', async () => {
      for (const field of ['total', 'subtotal', 'shippingFee', 'tax', 'unitPrice', 'items']) {
        const res = await post({ [field]: field === 'items' ? [] : 1 });
        expect([field, res.status]).toEqual([field, 400]);
      }
      expect(await ordersOf(p)).toBe(0);
    });

    it.each(['01012345678', '+201012345678', '+20 10 1234 5678', '0020 101 234 5678', '010-1234-5678', '(010) 1234 5678', '٠١٠١٢٣٤٥٦٧٨'])('accepts the phone %s and stores it as 01012345678', async (phone) => {
      const s = await guestCart([[p, 1]]);
      const res = track(await placeCheckout(server(), sess(s), { guestPhone: phone, guestName: '  أحمد محمد  ' }));
      expect(res.status).toBe(201);
      const row = await prisma.order.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.guestPhone).toBe('01012345678');
      expect(row.guestName).toBe('أحمد محمد');
    });

    it('does not store an address for a pickup', async () => {
      const s = await guestCart([[p, 1]]);
      const res = track(await placeCheckout(server(), sess(s), { deliveryAddress: 'should be ignored' }));
      expect(res.status).toBe(201);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: res.body.id } })).deliveryAddress).toBeNull();
    });
  });

  describe('the price the customer reviewed', () => {
    it('refuses with the new figures when a price changed, charges nothing, and keeps the cart', async () => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 2]]);
      const body = await checkoutBody(server(), sess(sid)); // the customer reviewed 200
      expect(body.expectedSubtotal).toBe('200');
      await prisma.product.update({ where: { id: p }, data: { price: 120 } });

      const res = await http().post('/orders/checkout').set(sess(sid)).send(body);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'PRICE_CHANGED', subtotal: '240', items: [{ productId: p, unitPrice: '120' }] });
      expect(await ordersOf(p)).toBe(0);
      expect(await cartLines(sid)).toBe(1);
      expect(await inv(p)).toMatchObject({ stock: 10, reserved: 0 });

      // After reviewing the new total the same customer can place the order, at the new price.
      const again = track(await placeCheckout(server(), sess(sid)));
      expect(again.status).toBe(201);
      expect(again.body.total).toBe('240');
    });

    it('treats a client that lies about the total as a price change, never as the price', async () => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 1]]);
      const res = await placeCheckout(server(), sess(sid), { expectedSubtotal: '1' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('PRICE_CHANGED');
      expect(await ordersOf(p)).toBe(0);
    });

    it('follows a sale price that started after the customer reviewed the cart', async () => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 1]]);
      const body = await checkoutBody(server(), sess(sid));
      await prisma.product.update({ where: { id: p }, data: { salePrice: 80 } });
      const res = await http().post('/orders/checkout').set(sess(sid)).send(body);
      expect(res.status).toBe(409);
      expect(res.body.subtotal).toBe('80');
    });
  });

  describe('parts that are no longer available', () => {
    it.each([
      ['unpublished', { isPublished: false }],
      ['deactivated', { isActive: false }],
    ])('refuses a part that was %s after it was added and lists it', async (_l, change) => {
      const p = await product(100, 10);
      const ok = await product(100, 10);
      const sid = await guestCart([[p, 1], [ok, 1]]);
      const body = await checkoutBody(server(), sess(sid));
      await prisma.product.update({ where: { id: p }, data: change });
      const res = await http().post('/orders/checkout').set(sess(sid)).send(body);
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'ITEMS_UNAVAILABLE', items: [{ productId: p }] });
      expect(await cartLines(sid)).toBe(2);
      expect(await inv(ok)).toMatchObject({ reserved: 0 });
    });

    it('reports every part whose quantity is no longer in stock, with what is left', async () => {
      const a = await product(10, 5);
      const b = await product(10, 5);
      const sid = await guestCart([[a, 3], [b, 4]]);
      const body = await checkoutBody(server(), sess(sid));
      await prisma.inventory.update({ where: { productId: a }, data: { stock: 2 } });
      await prisma.inventory.update({ where: { productId: b }, data: { stock: 0 } });
      const res = await http().post('/orders/checkout').set(sess(sid)).send(body);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('STOCK_CHANGED');
      expect(res.body.items.map((i: { productId: string; requested: number; available: number }) => [i.productId, i.requested, i.available]).sort()).toEqual(
        [[a, 3, 2], [b, 4, 0]].sort(),
      );
      expect(await cartLines(sid)).toBe(2);
    });
  });

  describe('repeated and simultaneous requests', () => {
    it('returns the same order for the same key and takes the stock once', async () => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 2]]);
      const body = await checkoutBody(server(), sess(sid));
      const first = track(await http().post('/orders/checkout').set(sess(sid)).send(body));
      const second = await http().post('/orders/checkout').set(sess(sid)).send(body);
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body.id).toBe(first.body.id);
      expect(await ordersOf(p)).toBe(1);
      expect(await inv(p)).toMatchObject({ reserved: 2 });
    });

    it('five simultaneous requests with one key make one order', async () => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 3]]);
      const body = await checkoutBody(server(), sess(sid));
      const results = await Promise.all(Array.from({ length: 5 }, () => http().post('/orders/checkout').set(sess(sid)).send(body)));
      results.forEach(track);
      expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]); // every copy gets the one order
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await ordersOf(p)).toBe(1);
      expect(await inv(p)).toMatchObject({ reserved: 3 });
    });

    it('two tabs with different keys on one cart make one order, never two', async () => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 2]]);
      const a = await checkoutBody(server(), sess(sid));
      const b = await checkoutBody(server(), sess(sid));
      const results = await Promise.all([a, b].map((body) => http().post('/orders/checkout').set(sess(sid)).send(body)));
      results.forEach(track);
      expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
      expect(await ordersOf(p)).toBe(1);
      expect(await inv(p)).toMatchObject({ reserved: 2 });
    });

    it("does not hand a guest's order to someone who signs in and reuses the key", async () => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 1]]);
      const body = await checkoutBody(server(), sess(sid));
      track(await http().post('/orders/checkout').set(sess(sid)).send(body));
      const res = await http().post('/orders/checkout').set(authed(customerToken)).send(body);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    });
  });

  describe('all or nothing', () => {
    it('leaves no order, no reservation and the cart intact when a later step fails', async () => {
      const a = await product(10, 5);
      const b = await product(10, 5);
      const sid = await guestCart([[a, 1], [b, 1]]);
      const service = app.get(OrdersService) as unknown as { reserveStock: (...args: unknown[]) => Promise<void> };
      const original = service.reserveStock.bind(service);
      let calls = 0;
      const spy = jest.spyOn(service, 'reserveStock').mockImplementation(async (...args: unknown[]) => {
        calls++;
        if (calls === 2) throw new Error('simulated database failure');
        return original(...args);
      });
      try {
        const res = await placeCheckout(server(), sess(sid));
        expect(res.status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      expect(await inv(a)).toMatchObject({ stock: 5, reserved: 0 });
      expect(await inv(b)).toMatchObject({ stock: 5, reserved: 0 });
      expect(await ordersOf(a)).toBe(0);
      expect(await cartLines(sid)).toBe(2);
      expect(await prisma.payment.count({ where: { order: { items: { some: { productId: { in: [a, b] } } } } } })).toBe(0);
      // and the customer can simply try again
      expect(track(await placeCheckout(server(), sess(sid))).status).toBe(201);
    });

    it('clears the cart only after the order exists', async () => {
      const p = await product(10, 5);
      const sid = await guestCart([[p, 1]]);
      const res = track(await placeCheckout(server(), sess(sid)));
      expect(res.status).toBe(201);
      expect(await cartLines(sid)).toBe(0);
      expect(res.body.items).toHaveLength(1);
    });

    it('links a signed-in buyer to one profile and keeps the contact details on the order', async () => {
      const p = await product(10, 5);
      await http().post('/cart/items').set(authed(customerToken)).send({ productId: p, quantity: 1 });
      const res = track(await placeCheckout(server(), authed(customerToken), { guestName: 'Signed In Buyer', guestPhone: '+201112223334' }));
      expect(res.status).toBe(201);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: res.body.id }, include: { customer: true } });
      expect(order.customer?.userId).toBeTruthy();
      expect(order.guestPhone).toBe('01112223334');
      expect(await prisma.customerProfile.count({ where: { userId: order.customer!.userId } })).toBe(1);
    });
  });

  describe('shipping that is not worked out yet', () => {
    const makeOrder = async (over: Record<string, unknown>) => {
      const p = await product(100, 10);
      const sid = await guestCart([[p, 2]]);
      return track(await placeCheckout(server(), sess(sid), over)).body as { id: string; total: string; shippingPending: boolean; confirmationToken: string };
    };
    const setFee = (id: string, shippingFee: unknown, token = staffToken) => http().patch(`/orders/${id}/shipping`).set(authed(token)).send({ shippingFee });

    it('a delivery order starts with shipping pending and a total of the goods only; a pickup does not', async () => {
      const d = await makeOrder({ fulfillmentMethod: 'DELIVERY', deliveryAddress: '12 Tahrir St, Cairo' });
      expect(d).toMatchObject({ shippingPending: true, total: '200' });
      const pickup = await makeOrder({});
      expect(pickup).toMatchObject({ shippingPending: false, total: '200' });
      const view = await http().get(`/orders/${d.id}/confirmation`).set('x-order-token', d.confirmationToken);
      expect(view.body).toMatchObject({ shippingPending: true, shippingFee: '0', subtotal: '200', total: '200' });
    });

    it('staff set the fee: the server recomputes the total, the payment follows, the subtotal is kept, and it is logged', async () => {
      const d = await makeOrder({ fulfillmentMethod: 'DELIVERY', deliveryAddress: '12 Tahrir St, Cairo' });
      const res = await setFee(d.id, '60.50');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ shippingPending: false, shippingFee: '60.5', subtotal: '200', total: '260.5' });
      expect(res.body.payments[0].amount).toBe('260.5');
      expect(res.body.statusHistory.some((h: { note?: string }) => h.note?.includes('Shipping fee set to 60.5'))).toBe(true);
      const again = await setFee(d.id, '45');
      expect(again.body).toMatchObject({ shippingFee: '45', total: '245' });
    });

    it('refuses a fee for a pickup, for a paid order, from a customer, and a bad amount', async () => {
      const pickup = await makeOrder({});
      expect((await setFee(pickup.id, '10')).status).toBe(409);
      const d = await makeOrder({ fulfillmentMethod: 'DELIVERY', deliveryAddress: '12 Tahrir St, Cairo' });
      expect((await setFee(d.id, '10', customerToken)).status).toBe(403);
      expect((await http().patch(`/orders/${d.id}/shipping`).send({ shippingFee: '10' })).status).toBe(401);
      for (const bad of ['-5', 'abc', '', '1e3', '10.999', undefined]) expect([bad, (await setFee(d.id, bad)).status]).toEqual([bad, 400]);
      await http().post(`/orders/${d.id}/payment`).set(authed(adminToken)).send({ status: 'PAID' });
      expect((await setFee(d.id, '10')).status).toBe(409);
      expect((await setFee(randomUUID(), '10')).status).toBe(404);
    });
  });
});
