import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { cairoCreatedAtFilter } from '../orders/cairo-range';
import { AuditKind } from './dto/audit-query.dto';

/** The audit log is read by ADMIN/SUPER_ADMIN only. The account shown beside an entry never includes the password hash. */
const WHO = { select: { id: true, email: true, firstName: true, lastName: true } } as const;

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  private where(query: { entityType?: string; userId?: string; kind?: AuditKind; from?: string; to?: string }): Prisma.AuditLogWhereInput {
    const { entityType, userId, kind, from, to } = query;
    const where: Prisma.AuditLogWhereInput = {};
    if (entityType) where.entityType = entityType;
    if (userId) where.userId = userId;
    const day = cairoCreatedAtFilter(from, to); // a bad date is a 400
    if (day) where.createdAt = day;
    if (kind === 'login') where.action = 'auth.login';
    else if (kind === 'login_failed') where.action = 'auth.login_failed';
    else if (kind === 'denied') where.metadata = { path: ['outcome'], equals: 'denied' };
    else if (kind === 'changes') where.OR = [{ metadata: { path: ['outcome'], equals: 'ok' } }, { action: 'product.delete' }];
    return where;
  }

  list(query: { page?: number; limit?: number; entityType?: string; userId?: string; kind?: AuditKind; from?: string; to?: string }) {
    const { page = 1, limit = 50 } = query;
    const where = this.where(query);
    const skip = (Number(page) - 1) * Number(limit);
    return this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, include: { user: WHO }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: Number(limit) }),
      this.prisma.auditLog.count({ where }),
    ]).then(([items, total]) => ({ items, total, page: Number(page), limit: Number(limit) }));
  }

  /** The values the filters offer: the kinds of record that exist and the staff accounts that have entries (at most 100). */
  async facets() {
    const [types, people] = await Promise.all([
      this.prisma.auditLog.groupBy({ by: ['entityType'], _count: { _all: true }, orderBy: { entityType: 'asc' }, take: 100 }),
      this.prisma.auditLog.groupBy({ by: ['userId'], where: { userId: { not: null } }, _count: { _all: true }, orderBy: { _count: { userId: 'desc' } }, take: 100 }),
    ]);
    const users = await this.prisma.user.findMany({ where: { id: { in: people.map((p) => p.userId as string) } }, select: WHO.select });
    const byId = new Map(users.map((u) => [u.id, u]));
    return {
      entityTypes: types.map((t) => t.entityType),
      users: people.map((p) => byId.get(p.userId as string)).filter((u): u is NonNullable<typeof u> => !!u),
    };
  }

  log(userId: string | undefined, action: string, entityType: string, entityId?: string, metadata?: Prisma.InputJsonValue) {
    return this.prisma.auditLog.create({ data: { userId, action, entityType, entityId, metadata } });
  }
}
