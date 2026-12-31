import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { RoleName } from '@prisma/client';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORDER_CONFIRMATION_TEMPLATE_KEY, DEFAULT_ORDER_CONFIRMATION_TEMPLATE } from '../src/orders/confirmation-template';
import { createTestApp } from './create-test-app';

/** The saved WhatsApp text for confirming an order: a default, editable by order staff, resettable. */
describe('Order confirmation template (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const PASSWORD = `pw-${randomUUID()}`;
  const emails: string[] = [];
  const createdRoles: RoleName[] = [];
  let service: string;
  let follower: string;
  let order: string;
  let customer: string;
  let backup: { value: unknown } | null = null;

  const http = () => request(app.getHttpServer());
  const authed = (t: string) => ({ Authorization: `Bearer ${t}` });
  async function user(label: string, roleName?: RoleName) {
    const email = `oct-${run}-${label}@example.test`;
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

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    backup = await prisma.systemSetting.findUnique({ where: { key: ORDER_CONFIRMATION_TEMPLATE_KEY } });
    await prisma.systemSetting.deleteMany({ where: { key: ORDER_CONFIRMATION_TEMPLATE_KEY } });
    service = await user('boss', 'ADMIN');
    follower = await user('order', 'ORDER_MANAGER');
    order = await user('other', 'SERVICE_MANAGER');
    customer = await user('customer');
  });

  afterAll(async () => {
    await prisma.systemSetting.deleteMany({ where: { key: ORDER_CONFIRMATION_TEMPLATE_KEY } });
    if (backup) await prisma.systemSetting.create({ data: { key: ORDER_CONFIRMATION_TEMPLATE_KEY, value: backup.value as string } });
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    await prisma.auditLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
    await prisma.customerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    if (createdRoles.length) await prisma.role.deleteMany({ where: { name: { in: createdRoles } } });
    await app.close();
  });

  it('is closed to the public, customers and staff of other areas', async () => {
    expect((await http().get('/orders/confirmation-template')).status).toBe(401);
    for (const t of [customer, order]) {
      expect((await http().get('/orders/confirmation-template').set(authed(t))).status).toBe(403);
      expect((await http().put('/orders/confirmation-template').set(authed(t)).send({ template: 'x'.repeat(20) })).status).toBe(403);
      expect((await http().delete('/orders/confirmation-template').set(authed(t))).status).toBe(403);
    }
  });

  it('lets the order follow-up account read the text but not change it', async () => {
    expect((await http().get('/orders/confirmation-template').set(authed(follower))).status).toBe(200);
    expect((await http().put('/orders/confirmation-template').set(authed(follower)).send({ template: 'x'.repeat(20) })).status).toBe(403);
    expect((await http().delete('/orders/confirmation-template').set(authed(follower))).status).toBe(403);
  });

  it('starts with the default text, which names every detail the button fills in', async () => {
    const res = await http().get('/orders/confirmation-template').set(authed(service));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ template: DEFAULT_ORDER_CONFIRMATION_TEMPLATE, isDefault: true });
    for (const p of ['{الاسم}', '{رقم الطلب}', '{القطعة}', '{المبلغ}', '{طريقة الدفع}', '{رابط التتبع}']) expect(res.body.template).toContain(p);
  });

  it('saves an edited text and returns it afterwards', async () => {
    const text = 'أهلًا {الاسم}، تأكيد طلب {رقم الطلب}: {القطعة} بمبلغ {المبلغ}.';
    const put = await http().put('/orders/confirmation-template').set(authed(service)).send({ template: `  ${text}  ` });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ template: text, isDefault: false });
    expect((await http().get('/orders/confirmation-template').set(authed(service))).body.template).toBe(text);
  });

  it('refuses a missing, too short or too long text and unknown fields', async () => {
    for (const body of [{}, { template: '' }, { template: 'short' }, { template: 'x'.repeat(1001) }, { template: 'x'.repeat(20), extra: 1 }, { template: 5 }]) {
      expect([JSON.stringify(body), (await http().put('/orders/confirmation-template').set(authed(service)).send(body)).status]).toEqual([JSON.stringify(body), 400]);
    }
  });

  it('goes back to the default text on reset', async () => {
    const res = await http().delete('/orders/confirmation-template').set(authed(service));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ template: DEFAULT_ORDER_CONFIRMATION_TEMPLATE, isDefault: true });
  });
});
