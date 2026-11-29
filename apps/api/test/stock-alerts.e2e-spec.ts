import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** "Tell me when it is back": shoppers leave a contact for an out-of-stock part and staff see how many are waiting. */
describe('Back-in-stock requests (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = 'Sup3r-secret-pass-' + run;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  const productIds: string[] = [];
  let outOfStock: { id: string; sku: string };
  let staffToken: string;
  let inventoryToken: string;
  let customerToken: string;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  const alert = (productId: string, extra: Record<string, unknown> = {}) =>
    http().post('/wholesale/stock-alerts').send({ productId, fullName: `Waiting ${run}`, phone: '01012345678', ...extra });

  async function user(label: string, roleName?: RoleName) {
    const email = `sa-${run}-${label}@example.test`;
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

  async function part(key: string, opts: { stock?: number; reserved?: number; published?: boolean; active?: boolean } = {}) {
    const p = await prisma.product.create({
      data: {
        sku: `SA-${run}-${key}`,
        price: 100,
        isPublished: opts.published ?? true,
        isActive: opts.active ?? true,
        inventory: { create: { stock: opts.stock ?? 0, reserved: opts.reserved ?? 0 } },
        translations: { create: [{ locale: 'ar', name: `قطعة ${key}` }] },
      },
    });
    productIds.push(p.id);
    return { id: p.id, sku: p.sku };
  }

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    staffToken = await user('staff', 'WHOLESALE_MANAGER');
    inventoryToken = await user('inventory', 'INVENTORY_MANAGER');
    customerToken = await user('customer');
    outOfStock = await part('out');
  });

  afterAll(async () => {
    await prisma.wholesaleRequest.deleteMany({ where: { contactPerson: `Waiting ${run}` } });
    await prisma.notification.deleteMany({ where: { body: { contains: `SA-${run}` } } });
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

  it('stores a request for an out-of-stock part (SKU in the item) and returns only a reference', async () => {
    const res = await alert(outOfStock.id, { email: 'wait@example.com' });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(['createdAt', 'id', 'status']);
    const row = await prisma.wholesaleRequest.findUniqueOrThrow({ where: { id: res.body.id }, include: { items: true } });
    expect(row).toMatchObject({ businessType: 'STOCK_ALERT', status: 'NEW', phone: '01012345678', email: 'wait@example.com' });
    expect(row.items).toHaveLength(1);
    expect(row.items[0]).toMatchObject({ partCode: outOfStock.sku, quantity: 1, productName: 'قطعة out' });
  });

  it('alerts the staff with the part only: no name or phone of the shopper', async () => {
    const alerts = await prisma.notification.findMany({ where: { userId: null, title: 'Back-in-stock request', body: { contains: outOfStock.sku } } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].body).not.toContain(`Waiting ${run}`);
    expect(alerts[0].body).not.toContain('0101');
    expect(JSON.stringify(alerts[0].data)).not.toContain('0101');
  });

  it('gives the same shopper the existing request back, however the phone is typed', async () => {
    const first = await alert(outOfStock.id, { phone: '+20 101 234 5678' });
    const again = await alert(outOfStock.id, { phone: '0020-1012345678' });
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    const ids = new Set([first.body.id, again.body.id]);
    expect(ids.size).toBe(1);
    expect(await prisma.wholesaleRequest.count({ where: { contactPerson: `Waiting ${run}`, businessType: 'STOCK_ALERT' } })).toBe(1);
  });

  it('counts a different shopper separately, and a second part separately', async () => {
    const other = await part('out2');
    expect((await alert(outOfStock.id, { phone: '01199998888' })).status).toBe(201);
    expect((await alert(other.id)).status).toBe(201);
    expect(await prisma.wholesaleRequest.count({ where: { contactPerson: `Waiting ${run}` } })).toBe(3);
  });

  it('refuses a part that is in stock (409), also when everything left is reserved the part counts as out of stock', async () => {
    const inStock = await part('in', { stock: 5 });
    expect((await alert(inStock.id)).status).toBe(409);
    const held = await part('held', { stock: 3, reserved: 3 });
    expect((await alert(held.id)).status).toBe(201);
    const partly = await part('partly', { stock: 3, reserved: 2 });
    expect((await alert(partly.id)).status).toBe(409);
  });

  it('does not reveal unpublished, inactive or unknown parts (404)', async () => {
    const hidden = await part('hidden', { published: false });
    const off = await part('off', { active: false });
    for (const id of [hidden.id, off.id, randomUUID()]) expect((await alert(id)).status).toBe(404);
  });

  it.each([
    ['missing part', { productId: undefined }],
    ['non-UUID part', { productId: '123' }],
    ['short name', { fullName: 'x' }],
    ['invalid phone', { phone: 'call me' }],
    ['invalid email', { email: 'nope' }],
    ['unknown field', { status: 'CLOSED' }],
  ])('rejects %s with 400 and stores nothing', async (_label, extra) => {
    const before = await prisma.wholesaleRequest.count({ where: { businessType: 'STOCK_ALERT' } });
    const res = await alert(outOfStock.id, extra);
    expect(res.status).toBe(400);
    expect(await prisma.wholesaleRequest.count({ where: { businessType: 'STOCK_ALERT' } })).toBe(before);
  });

  it('shows staff how many are waiting per part, and closing a request stops counting it', async () => {
    const waiting = async (token: string) => {
      const res = await http().get('/wholesale/stock-alerts/summary').set(authed(token));
      expect(res.status).toBe(200);
      return Object.fromEntries((res.body as { sku: string; waiting: number }[]).map((r) => [r.sku, r.waiting]));
    };
    expect((await waiting(staffToken))[outOfStock.sku]).toBe(2);
    expect((await waiting(inventoryToken))[outOfStock.sku]).toBe(2);
    const list = await http().get('/wholesale/requests?type=alerts').set(authed(staffToken));
    const mine = (list.body.items as { id: string; contactPerson: string; items: { partCode: string }[] }[]).find((r) => r.contactPerson === `Waiting ${run}` && r.items[0].partCode === outOfStock.sku);
    expect(mine).toBeTruthy();
    await http().patch(`/wholesale/requests/${mine!.id}/status`).set(authed(staffToken)).send({ status: 'CLOSED' }).expect(200);
    expect((await waiting(staffToken))[outOfStock.sku]).toBe(1);
  });

  it('keeps the summary away from the public and from customers', async () => {
    expect((await http().get('/wholesale/stock-alerts/summary')).status).toBe(401);
    expect((await http().get('/wholesale/stock-alerts/summary').set(authed(customerToken))).status).toBe(403);
  });

  it('lists them under "alerts" and no longer under "wholesale"', async () => {
    const asWholesale = await http().get('/wholesale/requests?type=wholesale&limit=100').set(authed(staffToken));
    expect((asWholesale.body.items as { businessType: string }[]).some((r) => r.businessType === 'STOCK_ALERT')).toBe(false);
    const asAlerts = await http().get('/wholesale/requests?type=alerts&limit=100').set(authed(staffToken));
    expect((asAlerts.body.items as { businessType: string }[]).every((r) => r.businessType === 'STOCK_ALERT')).toBe(true);
  });
});
