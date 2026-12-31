import { randomUUID } from 'crypto';
import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { pageParams } from '../common/paging';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UpdateBusinessHourDto } from './dto/business-hour.dto';
import { confirmationTokenMatches } from '../orders/order-token';
import { phoneKey } from '../orders/phone';

import { ACTIVE_BOOKING_STATUSES, BOOKING_MOVES_FROM, RELEASES_SLOT, REMINDER_NOTE, WHATSAPP_CONFIRM_NOTE, MAINTENANCE_REMINDER_NOTE } from './booking-state';
import { ListBookingsQueryDto } from './dto/booking-admin.dto';
import { Prisma, BookingStatus } from '@prisma/client';
import { CONFIRMATION_TEMPLATE_KEY, DEFAULT_CONFIRMATION_TEMPLATE } from './confirmation-template';
import { DEFAULT_CLOSE_TIME, DEFAULT_OPEN_TIME, SLOT_STARTS, nowInBookingZone, slotEnd, slotHasPassed, slotsWithin, toMinutes } from './booking-time';
import { CreateBlockDto, RemoveBlockQueryDto } from './dto/block.dto';
import { DEFAULT_DONE_TEMPLATE, DONE_TEMPLATE_KEY } from './done-template';
import { ManualBookingDto } from './dto/manual-booking.dto';
import { cairoDayStart } from '../orders/cairo-range';

@Injectable()
export class BookingsService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  async getConfirmationTemplate() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: CONFIRMATION_TEMPLATE_KEY } });
    const saved = typeof row?.value === 'string' && row.value.trim() ? row.value : null;
    return { template: saved ?? DEFAULT_CONFIRMATION_TEMPLATE, isDefault: saved === null, defaultTemplate: DEFAULT_CONFIRMATION_TEMPLATE };
  }

  async setConfirmationTemplate(template: string, userId?: string) {
    await this.prisma.systemSetting.upsert({
      where: { key: CONFIRMATION_TEMPLATE_KEY },
      update: { value: template, updatedBy: userId },
      create: { key: CONFIRMATION_TEMPLATE_KEY, value: template, updatedBy: userId },
    });
    return this.getConfirmationTemplate();
  }

  async resetConfirmationTemplate() {
    await this.prisma.systemSetting.deleteMany({ where: { key: CONFIRMATION_TEMPLATE_KEY } });
    return this.getConfirmationTemplate();
  }

  async getDoneTemplate() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: DONE_TEMPLATE_KEY } });
    const saved = typeof row?.value === 'string' && row.value.trim() ? row.value : null;
    return { template: saved ?? DEFAULT_DONE_TEMPLATE, isDefault: saved === null, defaultTemplate: DEFAULT_DONE_TEMPLATE };
  }

  async setDoneTemplate(template: string, userId?: string) {
    await this.prisma.systemSetting.upsert({
      where: { key: DONE_TEMPLATE_KEY },
      update: { value: template, updatedBy: userId },
      create: { key: DONE_TEMPLATE_KEY, value: template, updatedBy: userId },
    });
    return this.getDoneTemplate();
  }

  async resetDoneTemplate() {
    await this.prisma.systemSetting.deleteMany({ where: { key: DONE_TEMPLATE_KEY } });
    return this.getDoneTemplate();
  }

  /**
   * A visit recorded by staff. It takes no BookingSlot, so it is accepted when the hour is full, blocked or outside the
   * opening hours, and on a past date. A done visit is stored as COMPLETED, with the completion dated at the visit itself
   * (never later than now) so the customer's history says when the work happened.
   */
  async createManual(dto: ManualBookingDto, userId?: string) {
    const dayStart = cairoDayStart(dto.date); // also refuses a date that does not exist
    const now = new Date();
    if (dto.done && dto.date > nowInBookingZone(now).date) throw new BadRequestException('A visit in the future cannot be done yet');
    const happened = new Date(Math.min(now.getTime(), dayStart.getTime() + toMinutes(dto.startTime) * 60_000));
    const status: BookingStatus = dto.done ? 'COMPLETED' : 'CONFIRMED';

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const booking = await tx.serviceBooking.create({
          data: {
            bookingRef: `BK-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            createdBy: userId,
            fullName: dto.fullName,
            phone: dto.phone.trim(),
            licenseNumber: dto.licenseNumber ?? '',
            modelId: dto.modelId,
            vehicleYear: dto.vehicleYear,
            date: new Date(dto.date),
            startTime: dto.startTime,
            endTime: slotEnd(dto.startTime),
            status,
            notes: dto.notes || undefined,
            services: { create: dto.serviceTypeIds.map((serviceTypeId) => ({ serviceTypeId })) },
          },
          select: { id: true },
        });
        await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, status: 'CONFIRMED', note: 'Added by staff', changedBy: userId, createdAt: dto.done ? happened : now } });
        if (dto.done) await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, status: 'COMPLETED', changedBy: userId, createdAt: happened } });
        return booking.id;
      });
      return this.getBooking(id);
    } catch (err) {
      if ((err as { code?: string }).code === 'P2003') throw new BadRequestException('Unknown vehicle model or service');
      throw err;
    }
  }

  listServiceTypes() {
    return this.prisma.serviceType.findMany({ where: { isActive: true }, include: { translations: true }, orderBy: { sortOrder: 'asc' } });
  }

  /**
   * Booking tracking for people without an account: the booking reference plus the phone used when booking. References
   * are built from the time, so they can be guessed; the phone is the second factor, and the route is rate limited. A
   * wrong reference, a wrong phone and a missing booking all answer the same 404, so nothing can be probed. Only a
   * summary and the status dates go back: no staff notes, staff names, plate, VIN or contact details.
   */
  async track(bookingRef: string, phone: string) {
    const wanted = phoneKey(phone);
    const booking = wanted
      ? await this.prisma.serviceBooking.findUnique({
          where: { bookingRef: bookingRef.trim().toUpperCase() },
          include: {
            customer: { select: { phone: true } },
            model: { select: { name: true } },
            services: { include: { serviceType: { select: { slug: true, translations: { select: { locale: true, name: true } } } } } },
            statusHistory: { where: { OR: [{ note: null }, { note: { notIn: [REMINDER_NOTE, WHATSAPP_CONFIRM_NOTE, MAINTENANCE_REMINDER_NOTE] } }] }, select: { status: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
          },
        })
      : null;
    const matches = booking && (phoneKey(booking.phone) === wanted || phoneKey(booking.customer?.phone) === wanted);
    if (!booking || !matches) throw new NotFoundException('No booking found with these details');
    return {
      bookingRef: booking.bookingRef,
      status: booking.status,
      date: booking.date,
      startTime: booking.startTime,
      endTime: booking.endTime,
      createdAt: booking.createdAt,
      vehicle: { model: booking.model?.name ?? null, year: booking.vehicleYear },
      services: booking.services.map((x) => ({ slug: x.serviceType.slug, translations: x.serviceType.translations })),
      history: booking.statusHistory,
    };
  }

  async availableSlots(dateStr: string) {
    // Date-only ISO strings parse as UTC midnight; use UTC getters so the
    // weekday does not depend on the server timezone.
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Invalid date');
    // business hours: check BusinessHour for dayOfWeek
    const hours = await this.hoursFor(date.getUTCDay());
    const starts = this.openSlotStarts(hours);
    if (starts.length === 0) return [];

    // blocked slots for date
    const blocked = await this.prisma.blockedSlot.findMany({ where: { date } });
    const blockedSet = new Set(blocked.map((b) => b.startTime));

    // existing bookings
    const bookings = await this.prisma.serviceBooking.findMany({
      where: { date, status: { notIn: ['CANCELLED', 'REJECTED'] } },
      select: { startTime: true },
    });
    const bookedSet = new Set(bookings.map((b) => b.startTime));

    return starts.map((s) => ({
      startTime: s,
      endTime: slotEnd(s),
      available: !blockedSet.has(s) && !bookedSet.has(s) && !slotHasPassed(dateStr, s),
    }));
  }

  /** A day with no saved hours is open 10:00 to 20:00 (the booking defaults). */
  private async hoursFor(dayOfWeek: number) {
    const bh = await this.prisma.businessHour.findUnique({ where: { dayOfWeek } });
    return { isClosed: bh?.isClosed ?? false, openTime: bh?.openTime ?? DEFAULT_OPEN_TIME, closeTime: bh?.closeTime ?? DEFAULT_CLOSE_TIME };
  }

  /** The slots that fall fully inside the opening hours (none on a closed day). */
  private openSlotStarts(h: { isClosed: boolean; openTime: string; closeTime: string }) {
    return h.isClosed ? [] : slotsWithin(h.openTime, h.closeTime);
  }

  /** The week as the workshop has set it, one entry per day (0 = Sunday). */
  async listBusinessHours() {
    const rows = await this.prisma.businessHour.findMany();
    return Array.from({ length: 7 }, (_, dayOfWeek) => {
      const row = rows.find((r) => r.dayOfWeek === dayOfWeek);
      return { dayOfWeek, isClosed: row?.isClosed ?? false, openTime: row?.openTime ?? DEFAULT_OPEN_TIME, closeTime: row?.closeTime ?? DEFAULT_CLOSE_TIME };
    });
  }

  async setBusinessHour(dayOfWeek: number, dto: UpdateBusinessHourDto) {
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) throw new BadRequestException('Day must be 0 (Sunday) to 6 (Saturday)');
    if (dto.openTime >= dto.closeTime) throw new BadRequestException('Opening time must be before closing time');
    await this.prisma.businessHour.upsert({
      where: { dayOfWeek },
      update: { isClosed: dto.isClosed, openTime: dto.openTime, closeTime: dto.closeTime },
      create: { dayOfWeek, isClosed: dto.isClosed, openTime: dto.openTime, closeTime: dto.closeTime },
    });
    return (await this.listBusinessHours())[dayOfWeek];
  }

  /**
   * The order a booking may be linked to: the caller must own it (signed in) or hold its confirmation token (guest).
   * Anything else is left unlinked without an error, so the answer never reveals whether an order id exists.
   */
  private async linkableOrderId(orderId: string | undefined, userId: string | undefined, orderToken: string | undefined) {
    if (!orderId) return undefined;
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, customer: { select: { userId: true } } } });
    if (!order) return undefined;
    const owner = Boolean(userId && order.customer?.userId === userId);
    return owner || confirmationTokenMatches(order.id, orderToken) ? order.id : undefined;
  }

  async createBooking(userId: string | undefined, dto: any, orderToken?: string) {
    const date = new Date(dto.date);
    if (!SLOT_STARTS.includes(dto.startTime)) throw new BadRequestException('Invalid slot');
    if (!this.openSlotStarts(await this.hoursFor(date.getUTCDay())).includes(dto.startTime)) {
      throw new BadRequestException('The workshop is closed at that time');
    }
    if (slotHasPassed(String(dto.date).slice(0, 10), dto.startTime)) throw new BadRequestException('That time has already passed');
    const endTime = slotEnd(dto.startTime);
    const orderId = await this.linkableOrderId(dto.orderId, userId, orderToken);

    try {
      const booking = await this.prisma.$transaction(async (tx) => {
      // revalidate availability
      const existingBooking = await tx.serviceBooking.findFirst({
        where: { date, startTime: dto.startTime, status: { notIn: ['CANCELLED', 'REJECTED'] } },
      });
      if (existingBooking) throw new ConflictException('Slot already booked');

      const blocked = await tx.blockedSlot.findFirst({ where: { date, startTime: dto.startTime } });
      if (blocked) throw new ConflictException('Slot blocked');

      // find or create slot record
      let slot = await tx.bookingSlot.findUnique({ where: { date_startTime: { date, startTime: dto.startTime } } });
      if (!slot) {
        slot = await tx.bookingSlot.create({ data: { date, startTime: dto.startTime, endTime } });
      }
      if (slot.isBlocked) throw new ConflictException('Slot blocked');

      // ensure no booking references this slot
      const slotBooked = await tx.serviceBooking.findUnique({ where: { slotId: slot.id } });
      if (slotBooked) throw new ConflictException('Slot already booked');

      let customerId: string | undefined;
      if (userId) {
        const profile = await tx.customerProfile.findUnique({ where: { userId } });
        customerId = profile?.id;
      }

      const bookingRef = `BK-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

      const booking = await tx.serviceBooking.create({
        data: {
          bookingRef,
          customerId,
          createdBy: userId,
          fullName: dto.fullName,
          phone: dto.phone,
          licenseNumber: dto.licenseNumber,
          modelId: dto.modelId,
          variantId: dto.variantId,
          vin: dto.vin,
          vehicleYear: dto.vehicleYear,
          slotId: slot.id,
          date,
          startTime: dto.startTime,
          endTime,
          status: 'PENDING_CONFIRMATION',
          notes: dto.notes,
          orderId,
          services: {
            create: dto.serviceTypeIds.map((sid: string) => ({ serviceTypeId: sid })),
          },
        },
        include: { services: { include: { serviceType: { include: { translations: true } } } } },
      });

      await tx.bookingStatusHistory.create({ data: { bookingId: booking.id, status: 'PENDING_CONFIRMATION', note: 'Booking created', changedBy: userId } });
      return booking;
    });
      await this.notifications.notifyStaff({
        type: 'BOOKING_CREATED',
        title: 'New booking request',
        body: `${dto.fullName} - ${dto.date} ${dto.startTime}`,
        data: { bookingRef: (booking as any).bookingRef },
      });
      return booking;
    } catch (err: any) {
      if (err?.code === 'P2002') throw new ConflictException('Slot already booked');
      if (err?.code === 'P2003') throw new BadRequestException('Unknown vehicle model, variant or service');
      throw err;
    }
  }

  /** What the staff screens need on a booking: the service names and vehicle model, and (once done) when and by whom it was completed. */
  private static readonly LIST_INCLUDE = {
    services: { include: { serviceType: { include: { translations: true } } } },
    model: true,
    slot: true,
    statusHistory: {
      where: { status: { in: ['COMPLETED', 'CANCELLED'] as BookingStatus[] }, OR: [{ note: null }, { note: { not: MAINTENANCE_REMINDER_NOTE } }] },
      orderBy: { createdAt: 'desc' as const },
      take: 1,
    },
  } satisfies Prisma.ServiceBookingInclude;

  /**
   * Adds completedAt / completedBy and cancelledAt / cancelledBy (the staff member's name) taken from the status history,
   * and drops the raw history. A booking ends once, so the latest COMPLETED/CANCELLED entry is the one that closed it.
   */
  private async withCompletion<T extends { statusHistory: { status: BookingStatus; createdAt: Date; changedBy: string | null }[] }>(rows: T[]) {
    const ids = [...new Set(rows.flatMap((r) => r.statusHistory.map((h) => h.changedBy).filter((x): x is string => Boolean(x))))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, firstName: true, lastName: true } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email.split('@')[0]]));
    return rows.map(({ statusHistory, ...r }) => {
      const end = statusHistory[0];
      const by = end?.changedBy ? nameOf.get(end.changedBy) ?? null : null;
      const done = end?.status === 'COMPLETED';
      const cancelled = end?.status === 'CANCELLED';
      return { ...r, completedAt: done ? end.createdAt : null, completedBy: done ? by : null, cancelledAt: cancelled ? end.createdAt : null, cancelledBy: cancelled ? by : null };
    });
  }

  /** Adds whatsappConfirmedAt / whatsappConfirmedBy (the staff member's name) from the history line markWhatsAppConfirmed() leaves. */
  private async withWhatsApp<T extends { id: string }>(rows: T[]) {
    if (rows.length === 0) return rows.map((r) => ({ ...r, whatsappConfirmedAt: null as Date | null, whatsappConfirmedBy: null as string | null }));
    const lines = await this.prisma.bookingStatusHistory.findMany({ where: { bookingId: { in: rows.map((r) => r.id) }, note: WHATSAPP_CONFIRM_NOTE }, orderBy: { createdAt: 'asc' }, select: { bookingId: true, createdAt: true, changedBy: true } });
    const ids = [...new Set(lines.map((l) => l.changedBy).filter((x): x is string => Boolean(x)))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, firstName: true, lastName: true } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email.split('@')[0]]));
    const first = new Map(lines.map((l) => [l.bookingId, l] as const).reverse());
    return rows.map((r) => {
      const l = first.get(r.id);
      return { ...r, whatsappConfirmedAt: l?.createdAt ?? null, whatsappConfirmedBy: l?.changedBy ? nameOf.get(l.changedBy) ?? null : null };
    });
  }

  /**
   * Records that staff opened the confirmation message on WhatsApp. Once only (one conditional INSERT, like markReminded), but a
   * repeat is not an error: the button can be pressed again to reopen the message and the first mark stays.
   */
  async markWhatsAppConfirmed(id: string, userId?: string) {
    // The row lock makes simultaneous clicks take turns, so the NOT EXISTS check below sees the first click's line.
    const added = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ServiceBooking" WHERE "id" = ${id} FOR UPDATE`;
      return tx.$executeRaw`
      INSERT INTO "BookingStatusHistory" ("id", "bookingId", "status", "note", "changedBy", "createdAt")
      SELECT ${randomUUID()}, b."id", b."status", ${WHATSAPP_CONFIRM_NOTE}, ${userId ?? null}, NOW()
      FROM "ServiceBooking" b
      WHERE b."id" = ${id}
        AND b."status" IN ('PENDING_CONFIRMATION', 'CONFIRMED', 'RESCHEDULED')
        AND NOT EXISTS (SELECT 1 FROM "BookingStatusHistory" h WHERE h."bookingId" = b."id" AND h."note" = ${WHATSAPP_CONFIRM_NOTE})`;
    });
    if (added === 0) {
      const b = await this.prisma.serviceBooking.findUnique({ where: { id }, select: { status: true } });
      if (!b) throw new NotFoundException('Booking not found');
      if (!ACTIVE_BOOKING_STATUSES.includes(b.status)) throw new ConflictException(`A ${b.status} booking is not confirmed on WhatsApp`);
    }
    return { id, whatsappConfirmed: true, first: added > 0 };
  }

  /** The filter for a list scope. "Today" is the workshop's today (Cairo), not the server's. */
  private listWhere(q: ListBookingsQueryDto): Prisma.ServiceBookingWhereInput {
    const today = new Date(nowInBookingZone().date);
    const where: Prisma.ServiceBookingWhereInput = {};
    if (q.scope === 'today') Object.assign(where, { date: today, status: { in: [...ACTIVE_BOOKING_STATUSES] } });
    else if (q.scope === 'upcoming') Object.assign(where, { date: { gt: today }, status: { in: [...ACTIVE_BOOKING_STATUSES] } });
    else if (q.scope === 'completed') where.status = 'COMPLETED';
    if (q.status) where.status = q.status;
    if (q.date) where.date = new Date(q.date);
    const text = q.search?.trim();
    if (text) {
      const digits = text.replace(/\D/g, '');
      where.OR = [
        { fullName: { contains: text, mode: 'insensitive' } },
        { bookingRef: { contains: text, mode: 'insensitive' } },
        { licenseNumber: { contains: text, mode: 'insensitive' } },
        ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
      ];
    }
    return where;
  }

  async listBookings(query: ListBookingsQueryDto) {
    const { skip, take, page: pageNo, limit: pageSize } = pageParams(query.page ?? 1, query.limit ?? 50, 50);
    const where = this.listWhere(query);
    const upcomingFirst = query.scope === 'today' || query.scope === 'upcoming';
    const [rows, total] = await Promise.all([
      this.prisma.serviceBooking.findMany({
        where,
        include: BookingsService.LIST_INCLUDE,
        orderBy: upcomingFirst ? [{ date: 'asc' }, { startTime: 'asc' }] : [{ date: 'desc' }, { startTime: 'asc' }],
        skip,
        take,
      }),
      this.prisma.serviceBooking.count({ where }),
    ]);
    return { items: await this.withWhatsApp(await this.withCompletion(rows)), total, page: pageNo, limit: pageSize };
  }

  /**
   * Tomorrow's active bookings (the workshop's tomorrow, Cairo), earliest first, for the team to remind by phone or
   * WhatsApp. "remindedAt/remindedBy" come from the history line left by markReminded().
   */
  async listReminders() {
    const today = new Date(nowInBookingZone().date);
    const tomorrow = new Date(today.getTime() + 86_400_000);
    const rows = await this.prisma.serviceBooking.findMany({
      where: { date: tomorrow, status: { in: [...ACTIVE_BOOKING_STATUSES] } },
      select: {
        id: true, bookingRef: true, fullName: true, phone: true, date: true, startTime: true, status: true,
        model: { select: { name: true } },
        services: { select: { serviceType: { select: { slug: true, translations: { select: { locale: true, name: true } } } } } },
        statusHistory: { where: { note: REMINDER_NOTE }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true, changedBy: true } },
      },
      orderBy: [{ startTime: 'asc' }, { createdAt: 'asc' }],
      take: 200,
    });
    const ids = [...new Set(rows.flatMap((r) => r.statusHistory.map((h) => h.changedBy).filter((x): x is string => Boolean(x))))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, firstName: true, lastName: true } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email.split('@')[0]]));
    const items = rows.map(({ statusHistory, services, model, ...r }) => ({
      ...r,
      model: model?.name ?? null,
      services: services.map((x) => ({ slug: x.serviceType.slug, translations: x.serviceType.translations })),
      remindedAt: statusHistory[0]?.createdAt ?? null,
      remindedBy: statusHistory[0]?.changedBy ? nameOf.get(statusHistory[0].changedBy) ?? null : null,
    }));
    return { date: tomorrow.toISOString().slice(0, 10), items };
  }

  /**
   * Marks a booking as "reminder opened" once. One conditional INSERT does the check and the write together (only for an
   * active booking with no reminder line yet), so two people clicking at the same moment leave one line and the second
   * gets 409. Nothing is sent: this only records that the team opened the reminder.
   */
  async markReminded(id: string, userId?: string) {
    const added = await this.prisma.$executeRaw`
      INSERT INTO "BookingStatusHistory" ("id", "bookingId", "status", "note", "changedBy", "createdAt")
      SELECT ${randomUUID()}, b."id", b."status", ${REMINDER_NOTE}, ${userId ?? null}, NOW()
      FROM "ServiceBooking" b
      WHERE b."id" = ${id}
        AND b."status" IN ('PENDING_CONFIRMATION', 'CONFIRMED', 'RESCHEDULED')
        AND NOT EXISTS (SELECT 1 FROM "BookingStatusHistory" h WHERE h."bookingId" = b."id" AND h."note" = ${REMINDER_NOTE})`;
    if (added === 0) {
      const b = await this.prisma.serviceBooking.findUnique({ where: { id }, select: { status: true } });
      if (!b) throw new NotFoundException('Booking not found');
      if (!ACTIVE_BOOKING_STATUSES.includes(b.status)) throw new ConflictException(`A ${b.status} booking does not need a reminder`);
      throw new ConflictException('This booking was already marked as reminded');
    }
    return { id, reminded: true };
  }

  /**
   * Customers due for their next maintenance: the last completed visit is at least `months` months old and no visit is
   * booked from today on. A customer is a phone number (its last ten digits), as in the customer search. Those not yet
   * reminded come first, the most recently due at the top.
   */
  async listDueMaintenance(months = 6) {
    const today = nowInBookingZone().date;
    const before = new Date(today);
    const dayOfMonth = before.getUTCDate();
    before.setUTCMonth(before.getUTCMonth() - months);
    if (before.getUTCDate() !== dayOfMonth) before.setUTCDate(0); // 31 August less 6 months is the end of February
    const cutoff = before.toISOString().slice(0, 10);

    const due = await this.prisma.$queryRaw<{ id: string; remindedAt: Date | null; changedBy: string | null; total: number }[]>`
      WITH keyed AS (
        SELECT b."id", b."status", b."date", b."startTime",
               CASE WHEN length(regexp_replace(b."phone", '\\D', '', 'g')) >= 7 THEN right(regexp_replace(b."phone", '\\D', '', 'g'), 10) ELSE b."id" END AS ckey
        FROM "ServiceBooking" b
      ), latest AS (
        SELECT DISTINCT ON (ckey) ckey, "id", "date" FROM keyed WHERE "status" = 'COMPLETED' ORDER BY ckey, "date" DESC, "startTime" DESC
      )
      SELECT l."id", h."createdAt" AS "remindedAt", h."changedBy", (COUNT(*) OVER())::int AS total
      FROM latest l
      LEFT JOIN LATERAL (
        SELECT "createdAt", "changedBy" FROM "BookingStatusHistory" WHERE "bookingId" = l."id" AND "note" = ${MAINTENANCE_REMINDER_NOTE} LIMIT 1
      ) h ON TRUE
      WHERE l."date" <= ${cutoff}::date
        AND NOT EXISTS (
          SELECT 1 FROM keyed k WHERE k.ckey = l.ckey AND k."status" IN ('PENDING_CONFIRMATION', 'CONFIRMED', 'RESCHEDULED') AND k."date" >= ${today}::date
        )
      ORDER BY (h."createdAt" IS NOT NULL), l."date" DESC, l."id"
      LIMIT 200`;

    const rows = await this.prisma.serviceBooking.findMany({
      where: { id: { in: due.map((d) => d.id) } },
      select: {
        id: true, fullName: true, phone: true, date: true, vehicleYear: true,
        model: { select: { name: true } },
        services: { select: { serviceType: { select: { slug: true, translations: { select: { locale: true, name: true } } } } } },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ids = [...new Set(due.map((d) => d.changedBy).filter((x): x is string => Boolean(x)))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, firstName: true, lastName: true } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email.split('@')[0]]));

    return {
      months,
      total: due[0]?.total ?? 0,
      items: due.flatMap((d) => {
        const row = byId.get(d.id);
        if (!row) return [];
        const { services, model, ...r } = row;
        return [{
          ...r,
          model: model?.name ?? null,
          services: services.map((x) => ({ slug: x.serviceType.slug, translations: x.serviceType.translations })),
          remindedAt: d.remindedAt,
          remindedBy: d.changedBy ? nameOf.get(d.changedBy) ?? null : null,
        }];
      }),
    };
  }

  /** Records once that staff opened the next-maintenance reminder for a completed visit; a repeat answers 409. */
  async markMaintenanceReminded(id: string, userId?: string) {
    // The row lock makes simultaneous clicks take turns, so the NOT EXISTS check sees the first click's line.
    const added = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "ServiceBooking" WHERE "id" = ${id} FOR UPDATE`;
      return tx.$executeRaw`
        INSERT INTO "BookingStatusHistory" ("id", "bookingId", "status", "note", "changedBy", "createdAt")
        SELECT ${randomUUID()}, b."id", b."status", ${MAINTENANCE_REMINDER_NOTE}, ${userId ?? null}, NOW()
        FROM "ServiceBooking" b
        WHERE b."id" = ${id}
          AND b."status" = 'COMPLETED'
          AND NOT EXISTS (SELECT 1 FROM "BookingStatusHistory" h WHERE h."bookingId" = b."id" AND h."note" = ${MAINTENANCE_REMINDER_NOTE})`;
    });
    if (added === 0) {
      const b = await this.prisma.serviceBooking.findUnique({ where: { id }, select: { status: true } });
      if (!b) throw new NotFoundException('Booking not found');
      if (b.status !== 'COMPLETED') throw new ConflictException('Only a completed visit can have a maintenance reminder');
      throw new ConflictException('This customer was already marked as reminded');
    }
    return { id, reminded: true };
  }

  /** The day's counts by status (default: today in Cairo), for the small summary at the top of the bookings page. */
  async summary(dateStr?: string) {
    const date = dateStr ?? nowInBookingZone().date;
    const rows = await this.prisma.serviceBooking.groupBy({ by: ['status'], where: { date: new Date(date) }, _count: { _all: true } });
    const n = (s: BookingStatus) => rows.find((r) => r.status === s)?._count._all ?? 0;
    const cancelled = n('CANCELLED') + n('REJECTED');
    const total = rows.reduce((sum, r) => sum + r._count._all, 0);
    return { date, total, awaiting: n('PENDING_CONFIRMATION'), confirmed: n('CONFIRMED') + n('RESCHEDULED'), completed: n('COMPLETED'), cancelled };
  }

  async getBooking(id: string) {
    const b = await this.prisma.serviceBooking.findUnique({
      where: { id },
      include: { ...BookingsService.LIST_INCLUDE, statusHistory: { orderBy: { createdAt: 'asc' } }, order: { select: { id: true, orderNumber: true } } },
    });
    if (!b) throw new NotFoundException('Booking not found');
    const [withDone] = await this.withCompletion([
      { ...b, statusHistory: b.statusHistory.filter((h) => h.status === 'COMPLETED' && h.note !== MAINTENANCE_REMINDER_NOTE).slice(-1) },
    ]);
    const [withWa] = await this.withWhatsApp([withDone]);
    return { ...withWa, statusHistory: b.statusHistory };
  }

  /**
   * Moves a booking to a new status in one transaction. The change only happens when the booking is currently in a
   * status that may move there (see booking-state.ts), so a cancelled booking can never be completed and two clicks on
   * "done" cannot both succeed: the second one gets 409. The history row records who did it and when.
   */
  async updateStatus(id: string, status: BookingStatus, note?: string, userId?: string) {
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.serviceBooking.updateMany({
        where: { id, status: { in: [...BOOKING_MOVES_FROM[status]] } },
        data: { status, ...(RELEASES_SLOT(status) ? { slotId: null } : {}) },
      });
      if (moved.count === 0) {
        const current = await tx.serviceBooking.findUnique({ where: { id }, select: { status: true } });
        if (!current) throw new NotFoundException('Booking not found');
        throw new ConflictException(`A ${current.status} booking cannot be changed to ${status}`);
      }
      await tx.bookingStatusHistory.create({ data: { bookingId: id, status, note, changedBy: userId } });
    });
    return this.getBooking(id);
  }

  /** The one-click "service done" action. */
  complete(id: string, userId?: string, note?: string) {
    return this.updateStatus(id, 'COMPLETED', note, userId);
  }

  /** One slot, from the older block-slot route: the same as blocking the range of that single hour. */
  blockSlot(dateStr: string, startTime: string, reason?: string, userId?: string) {
    return this.blockRange({ date: dateStr, from: startTime, to: slotEnd(startTime), reason }, userId);
  }

  /** Whole-hour starts inside [from, to). */
  private startsBetween(candidates: string[], from: string, to: string) {
    return candidates.filter((s) => toMinutes(s) >= toMinutes(from) && toMinutes(s) < toMinutes(to));
  }

  private checkRange(dto: { from?: string; to?: string }) {
    if (Boolean(dto.from) !== Boolean(dto.to)) throw new BadRequestException('Give both from and to, or neither for the whole day');
    if (dto.from && dto.to && toMinutes(dto.from) >= toMinutes(dto.to)) throw new BadRequestException('from must be before to');
  }

  /**
   * Closes the open hours of a day (or of a range inside it) for new appointments, one BlockedSlot row per hour, and marks
   * the matching BookingSlot rows. Hours already blocked are skipped, so repeating a request changes nothing. Bookings that
   * already sit in that time are never cancelled: they are reported (409 HAS_BOOKINGS) until the caller sends confirm.
   */
  async blockRange(dto: CreateBlockDto, userId?: string) {
    this.checkRange(dto);
    if (dto.date < nowInBookingZone().date) throw new BadRequestException('Cannot block a date that has passed');
    const date = new Date(dto.date);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Invalid date');
    let starts = this.openSlotStarts(await this.hoursFor(date.getUTCDay()));
    if (dto.from && dto.to) starts = this.startsBetween(starts, dto.from, dto.to);
    if (starts.length === 0) throw new BadRequestException('There are no bookable hours in that range');

    const existing = await this.prisma.blockedSlot.findMany({ where: { date, startTime: { in: starts } }, select: { startTime: true } });
    const done = new Set(existing.map((b) => b.startTime));
    const fresh = starts.filter((s) => !done.has(s));

    const bookings = await this.prisma.serviceBooking.findMany({
      where: { date, startTime: { in: starts }, status: { in: [...ACTIVE_BOOKING_STATUSES] } },
      select: { id: true, bookingRef: true, startTime: true, fullName: true },
      orderBy: { startTime: 'asc' },
    });
    if (bookings.length > 0 && !dto.confirm) {
      throw new ConflictException({ code: 'HAS_BOOKINGS', message: 'Active bookings already sit in that time', bookings });
    }

    await this.prisma.$transaction(async (tx) => {
      if (fresh.length) await tx.blockedSlot.createMany({ data: fresh.map((startTime) => ({ date, startTime, reason: dto.reason || null, createdBy: userId })) });
      await tx.bookingSlot.updateMany({ where: { date, startTime: { in: starts } }, data: { isBlocked: true } });
    });
    return { blocked: fresh.length, alreadyBlocked: done.size, bookingsInRange: bookings.length };
  }

  /** Upcoming blocks (today on), consecutive hours with the same reason merged into one range. */
  async listBlocks() {
    const today = new Date(nowInBookingZone().date);
    const rows = await this.prisma.blockedSlot.findMany({ where: { date: { gte: today } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 500 });
    const items: { date: string; from: string; to: string; reason: string | null; slots: number }[] = [];
    for (const r of rows) {
      const date = r.date.toISOString().slice(0, 10);
      const last = items[items.length - 1];
      if (last && last.date === date && last.to === r.startTime && (last.reason ?? null) === (r.reason ?? null)) {
        last.to = slotEnd(r.startTime);
        last.slots += 1;
      } else {
        items.push({ date, from: r.startTime, to: slotEnd(r.startTime), reason: r.reason ?? null, slots: 1 });
      }
    }
    return { items };
  }

  /** Opens a day or a range again. 404 when nothing was blocked there. */
  async unblockRange(q: RemoveBlockQueryDto) {
    this.checkRange(q);
    const date = new Date(q.date);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Invalid date');
    const where: Prisma.BlockedSlotWhereInput = { date, ...(q.from && q.to ? { startTime: { in: this.startsBetween(SLOT_STARTS, q.from, q.to) } } : {}) };
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.blockedSlot.findMany({ where, select: { startTime: true } });
      if (rows.length === 0) throw new NotFoundException('Nothing is blocked there');
      await tx.blockedSlot.deleteMany({ where });
      await tx.bookingSlot.updateMany({ where: { date, startTime: { in: rows.map((r) => r.startTime) } }, data: { isBlocked: false } });
      return { removed: rows.length };
    });
  }
}
