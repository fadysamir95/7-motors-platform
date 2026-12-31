/**
 * Creates a staff account with one role (default: ORDER_MANAGER, the order follow-up account).
 *
 *   cd apps/api
 *   STAFF_EMAIL='orders@7motors.net' npx ts-node prisma/create-staff-user.ts   # generates a password and prints it once
 *   STAFF_EMAIL=... STAFF_ROLE=SERVICE_MANAGER STAFF_PASSWORD='your-own' npx ts-node prisma/create-staff-user.ts
 *
 * Run it yourself on the machine that owns the database. An e-mail that already has an account is refused.
 * The password is stored only as a bcrypt hash; to change it later use reset-admin-password.ts with ADMIN_EMAIL.
 */
import { PrismaClient, RoleName } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.STAFF_EMAIL ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Set STAFF_EMAIL to a valid e-mail address.');
  const roleName = (process.env.STAFF_ROLE || 'ORDER_MANAGER') as RoleName;
  if (!Object.values(RoleName).includes(roleName)) throw new Error(`STAFF_ROLE must be one of: ${Object.values(RoleName).join(', ')}`);
  const supplied = process.env.STAFF_PASSWORD;
  if (supplied !== undefined && (supplied.length < 12 || supplied.length > 72)) throw new Error('STAFF_PASSWORD must be 12 to 72 characters long.');
  const password = supplied ?? randomBytes(15).toString('base64url');
  if (await prisma.user.findUnique({ where: { email } })) throw new Error(`An account with the e-mail ${email} already exists.`);

  const role = await prisma.role.upsert({ where: { name: roleName }, update: {}, create: { name: roleName } });
  const user = await prisma.user.create({ data: { email, passwordHash: await bcrypt.hash(password, 12), roles: { create: { roleId: role.id } } } });
  await prisma.auditLog.create({ data: { userId: user.id, action: 'auth.staff_created', entityType: 'User', entityId: user.id, metadata: { by: 'create-staff-user script', role: roleName } } });

  console.log(`Created ${email} with the role ${roleName}.`);
  if (supplied === undefined) console.log(`Password (shown once, store it in a password manager): ${password}`);
}

main()
  .catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); })
  .finally(() => prisma.$disconnect());
