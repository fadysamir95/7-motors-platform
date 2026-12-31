import { NotificationType, Prisma } from '@prisma/client';

/** Which staff broadcasts each role works on. Administrators see all of them. */
const TYPES_BY_ROLE: Record<string, NotificationType[]> = {
  ORDER_MANAGER: ['ORDER_CREATED', 'SYSTEM'],
  SERVICE_MANAGER: ['BOOKING_CREATED'],
  MARKETPLACE_MODERATOR: ['CAR_LISTING_SUBMITTED'],
  WHOLESALE_MANAGER: ['WHOLESALE_REQUEST'],
  INVENTORY_MANAGER: ['LOW_STOCK'],
};

export function broadcastsFor(roles: readonly string[]): Prisma.NotificationWhereInput {
  if (roles.includes('SUPER_ADMIN') || roles.includes('ADMIN')) return { userId: null };
  return { userId: null, type: { in: [...new Set(roles.flatMap((r) => TYPES_BY_ROLE[r] ?? []))] } };
}
