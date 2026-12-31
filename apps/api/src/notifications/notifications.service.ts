import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { isStaff } from '../auth/staff-roles';
import { broadcastsFor } from './staff-scope';

type Viewer = { id: string; roles: string[] };

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private prisma: PrismaService) {}

  /**
   * A notification with no user is a staff broadcast (it names customers, for example a new booking), so only
   * staff may see it, and only the roles that work on that kind. Everyone else sees only what was addressed to them.
   */
  private visibleTo(viewer: Viewer): Prisma.NotificationWhereInput {
    return isStaff(viewer.roles) ? { OR: [{ userId: viewer.id }, broadcastsFor(viewer.roles)] } : { userId: viewer.id };
  }

  list(viewer: Viewer) {
    return this.prisma.notification.findMany({ where: this.visibleTo(viewer), orderBy: { createdAt: 'desc' }, take: 100 });
  }

  unreadCount(viewer: Viewer) {
    return this.prisma.notification.count({ where: { AND: [this.visibleTo(viewer), { isRead: false }] } });
  }

  /** Marks one notification as read, but only one the viewer is allowed to see. */
  async markRead(viewer: Viewer, id: string) {
    const changed = await this.prisma.notification.updateMany({ where: { AND: [{ id }, this.visibleTo(viewer)] }, data: { isRead: true } });
    if (changed.count === 0) throw new NotFoundException('Notification not found');
    return this.prisma.notification.findUniqueOrThrow({ where: { id } });
  }

  /** Marks everything the viewer can see as read. A broadcast has one shared flag, so it is read for the team too. */
  async markAllRead(viewer: Viewer) {
    const changed = await this.prisma.notification.updateMany({ where: { AND: [this.visibleTo(viewer), { isRead: false }] }, data: { isRead: true } });
    return { updated: changed.count };
  }

  create(data: Prisma.NotificationUncheckedCreateInput) {
    return this.prisma.notification.create({ data });
  }

  /**
   * Alerts every staff member (a broadcast: no user). It runs after the real work has committed, so a failure
   * here is logged and swallowed: a customer's order or booking must never fail because an alert could not be saved.
   * Keep `body` free of contact details; staff open the record to see them.
   */
  async notifyStaff(input: { type: Prisma.NotificationUncheckedCreateInput['type']; title: string; body: string; data?: Prisma.InputJsonValue }) {
    try {
      await this.prisma.notification.create({ data: { ...input, userId: null } });
    } catch (e) {
      this.logger.warn(`Could not save a ${input.type} notification: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
