import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { cairoCreatedAtFilter } from './cairo-range';
import { pageParams } from '../common/paging';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { ACTIVE_STATUSES, canTransition, SALE_STATUSES, StockEffect, stockEffect } from './order-state';
import { expiryCutoff, expiryHours, ORDER_EXPIRY_SETTING } from './order-expiry';
import { confirmationToken, confirmationTokenMatches } from './order-token';
import { isStaff } from '../auth/staff-roles';
import { NotificationsService } from '../notifications/notifications.service';
import { phoneKey } from './phone';
import { effectivePrice } from '../catalog/pricing';
import { PrismaService } from '../prisma/prisma.service';
import { CheckoutDto } from './dto/checkout.dto';
import { CustomersService } from '../customers/customers.service';
import { CheckoutConflict } from './checkout-errors';
import { randomInt, randomUUID } from 'crypto';
import { DEFAULT_ORDER_CONFIRMATION_TEMPLATE, ORDER_CONFIRMATION_TEMPLATE_KEY, ORDER_WHATSAPP_CONFIRM_NOTE } from './confirmation-template';

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private customers: CustomersService,
    private notifications: NotificationsService,
  ) {}

  /**
   * Places an order from the caller's cart.
   *
   *  - Money is decided here. The browser sends only the idempotency key, the contact details and the products total
   *    it showed the customer (`expectedSubtotal`); that figure is never charged, only compared: if the real total is
   *    different the order is refused with PRICE_CHANGED and the new figures, so nobody pays an amount they did not review.
   *  - The whole decision runs in one transaction that first locks the cart row. A second checkout of the same cart
   *    (another tab, a retry with a new key) waits, then finds the cart empty, so one cart can never become two orders.
   *  - Stock is reserved with one conditional UPDATE per product (see reserveStock).
   *  - The idempotency key is stored on the payment (unique). Repeating a request returns the original order; two
   *    simultaneous requests with the same key end in one order (the loser hits the unique index and gets the winner's).
   *  - A delivery order is created with the shipping fee pending: its total is the goods only until staff set the fee.
   */
  async checkout(userId: string | undefined, dto: CheckoutDto, sessionId?: string) {
    const customerId = userId ? await this.getCustomerId(userId) : undefined;

    const replay = await this.replayCheckout(dto.idempotencyKey, customerId);
    if (replay) return replay;

    // The cart belongs to the account, or to the guest session sent in the header. With neither there is no cart:
    // an undefined filter would match somebody else's.
    if (!userId && !(typeof sessionId === 'string' && sessionId.length > 0)) throw new BadRequestException('Cart is empty');
    const cart = await this.prisma.cart.findFirst({ where: userId ? { userId } : { sessionId }, select: { id: true } });
    if (!cart) throw new BadRequestException('Cart is empty');

    for (let attempt = 0; ; attempt++) {
      // Order numbers are time based plus a random part; on the rare clash a new number is drawn.
      const orderNumber = `ORD-${Date.now()}-${randomInt(1000, 10_000)}`;
      try {
        const placed = await this.prisma.$transaction((tx) => this.placeOrder(tx, cart.id, customerId, dto, orderNumber));
        if (!placed) {
          // The same request was placed by a simultaneous one while this one waited for the cart: return that order.
          const winner = await this.replayCheckout(dto.idempotencyKey, customerId);
          if (winner) return winner;
          throw new BadRequestException('Cart is empty');
        }
        const order = placed;
        await this.notifications.notifyStaff({
          type: 'ORDER_CREATED',
          title: 'New order',
          body: `${order.orderNumber} · ${order.total} EGP`,
          data: { orderId: order.id },
        });
        return { ...order, confirmationToken: confirmationToken(order.id) };
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          const target = JSON.stringify(e.meta?.target ?? '');
          if (target.includes('idempotencyKey')) {
            // A simultaneous request with the same key won: hand back its order.
            const winner = await this.replayCheckout(dto.idempotencyKey, customerId);
            if (winner) return winner;
          }
          if (target.includes('orderNumber') && attempt < 3) continue;
        }
        throw e;
      }
    }
  }

  /** The order a repeated request (same idempotency key) already produced, or null when the key is new. */
  private async replayCheckout(idempotencyKey: string, customerId: string | undefined) {
    const payment = await this.prisma.payment.findUnique({ where: { idempotencyKey } });
    if (!payment) return null;
    const order = await this.prisma.order.findUnique({ where: { id: payment.orderId }, include: { items: true } });
    if (!order) return null;
    // A key only gives the order back to the same buyer: the same account, or a guest order to a guest.
    if ((order.customerId ?? null) !== (customerId ?? null)) throw new CheckoutConflict({ code: 'IDEMPOTENCY_KEY_REUSED' });
    return { ...order, confirmationToken: confirmationToken(order.id) };
  }

  private async placeOrder(tx: Prisma.TransactionClient, cartId: string, customerId: string | undefined, dto: CheckoutDto, orderNumber: string) {
    // Lock the cart: concurrent checkouts of the same cart take turns.
    await tx.$queryRaw`SELECT "id" FROM "Cart" WHERE "id" = ${cartId} FOR UPDATE`;
    // Having waited for the lock, a repeat of a request that has meanwhile been placed is answered with that order.
    if (await tx.payment.findUnique({ where: { idempotencyKey: dto.idempotencyKey }, select: { id: true } })) return null;
    const items = await tx.cartItem.findMany({
      where: { cartId },
      include: { product: { include: { inventory: true } } },
      orderBy: { productId: 'asc' }, // a stable order, so two checkouts always take stock rows in the same sequence
    });
    if (items.length === 0) throw new BadRequestException('Cart is empty');

    // Parts that were taken off sale after they were added.
    const gone = items.filter((i) => !i.product.isActive || !i.product.isPublished || !i.product.inventory);
    if (gone.length) throw new CheckoutConflict({ code: 'ITEMS_UNAVAILABLE', items: gone.map((i) => ({ productId: i.productId, sku: i.product.sku })) });

    // Quantities that are no longer in stock (all of them are reported, not just the first).
    const short = items.filter((i) => i.product.inventory!.stock - i.product.inventory!.reserved < i.quantity);
    if (short.length) {
      throw new CheckoutConflict({
        code: 'STOCK_CHANGED',
        items: short.map((i) => ({ productId: i.productId, sku: i.product.sku, requested: i.quantity, available: Math.max(0, i.product.inventory!.stock - i.product.inventory!.reserved) })),
      });
    }

    // The price is decided here, from the catalog: the sale price when there is a valid one. Exact decimal arithmetic.
    const lines = items.map((i) => {
      const unit = effectivePrice(i.product.price, i.product.salePrice);
      return { productId: i.productId, sku: i.product.sku, quantity: i.quantity, unit, amount: unit.times(i.quantity) };
    });
    const subtotal = lines.reduce((sum, l) => sum.plus(l.amount), new Prisma.Decimal(0));
    if (!subtotal.equals(new Prisma.Decimal(dto.expectedSubtotal))) {
      throw new CheckoutConflict({ code: 'PRICE_CHANGED', subtotal: subtotal.toString(), items: lines.map((l) => ({ productId: l.productId, sku: l.sku, unitPrice: l.unit.toString() })) });
    }
    const tax = new Prisma.Decimal(0);
    const shippingFee = new Prisma.Decimal(0);
    const shippingPending = dto.fulfillmentMethod === 'DELIVERY';
    const total = subtotal.plus(tax).plus(shippingFee);

    for (const line of lines) {
      try {
        await this.reserveStock(tx, line.productId, line.quantity, line.sku);
      } catch (e) {
        if (!(e instanceof BadRequestException)) throw e;
        const inv = await tx.inventory.findUnique({ where: { productId: line.productId } });
        throw new CheckoutConflict({ code: 'STOCK_CHANGED', items: [{ productId: line.productId, sku: line.sku, requested: line.quantity, available: inv ? Math.max(0, inv.stock - inv.reserved) : 0 }] });
      }
    }

    const createdOrder = await tx.order.create({
      data: {
        orderNumber,
        customerId,
        guestName: dto.guestName,
        guestPhone: dto.guestPhone,
        status: 'CONFIRMED',
        stockHeld: true, // the reservation made just above; released on cancel, consumed on completion
        paymentStatus: 'PENDING',
        paymentMethod: dto.paymentMethod,
        fulfillmentMethod: dto.fulfillmentMethod,
        deliveryAddress: dto.fulfillmentMethod === 'DELIVERY' ? dto.deliveryAddress : undefined,
        notes: dto.notes || undefined,
        subtotal,
        tax,
        shippingFee,
        shippingPending,
        total,
        items: { create: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unit, subtotal: l.amount })) },
      },
      include: { items: true },
    });
    await tx.payment.create({ data: { orderId: createdOrder.id, method: dto.paymentMethod, status: 'PENDING', amount: total, idempotencyKey: dto.idempotencyKey } });
    await tx.orderStatusHistory.create({ data: { orderId: createdOrder.id, status: 'CONFIRMED', note: 'Order created' } });
    await tx.cartItem.deleteMany({ where: { cartId } }); // only after everything above succeeded
    return createdOrder;
  }

  /**
   * Staff set the delivery fee once it is known. The total is recomputed here (subtotal + tax + fee), the customer's
   * pending payment amount follows it, and the change is written to the history. Only while nothing has been paid.
   */
  async setShipping(id: string, shippingFee: string, userId?: string) {
    const fee = new Prisma.Decimal(shippingFee);
    await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.fulfillmentMethod !== 'DELIVERY') throw new ConflictException('Only a delivery order has a shipping fee');
      const total = order.subtotal.plus(order.tax).plus(fee);
      const claimed = await tx.order.updateMany({
        where: { id, status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] }, paymentStatus: { in: ['PENDING', 'FAILED'] }, total: order.total, shippingFee: order.shippingFee },
        data: { shippingFee: fee, shippingPending: false, total },
      });
      if (claimed.count !== 1) throw new ConflictException('The shipping fee can only be set while the order is unpaid; reload and try again');
      await tx.payment.updateMany({ where: { orderId: id, status: { in: ['PENDING', 'FAILED'] } }, data: { amount: total } });
      await tx.orderStatusHistory.create({ data: { orderId: id, status: order.status, note: `Shipping fee set to ${fee.toString()}`, changedBy: userId } });
    });
    return this.getOrder(id);
  }

  /**
   * Reserves `quantity` units with ONE conditional UPDATE: the availability check and the increment happen in
   * the same statement, so concurrent checkouts can never reserve more than `stock - reserved`
   * (a read-then-write here loses updates and oversells). Throws inside a transaction to roll everything back.
   */
  private async reserveStock(tx: Prisma.TransactionClient, productId: string, quantity: number, sku: string) {
    if (!Number.isInteger(quantity) || quantity <= 0) throw new BadRequestException(`Invalid quantity for ${sku}`);
    const updated = await tx.$executeRaw`
      UPDATE "Inventory"
      SET "reserved" = "reserved" + ${quantity}, "updatedAt" = NOW() AT TIME ZONE 'UTC'
      WHERE "productId" = ${productId} AND "stock" - "reserved" >= ${quantity}`;
    if (updated !== 1) throw new BadRequestException(`Insufficient stock for ${sku}`);
  }

  private async getCustomerId(userId: string): Promise<string | undefined> {
    return (await this.customers.ensureProfile(userId)).id;
  }

  /** Orders belonging to the authenticated user only. Never reads filters from the client. */
  async listMine(userId: string) {
    const profile = await this.customers.ensureProfile(userId);
    return this.listOrders({ profileId: profile.id });
  }

  async listOrders(query: any) {
    const { status, paymentStatus, view, fulfillment, whatsapp, customerId, profileId, from, to, page = 1, limit = 20 } = query;
    const where: any = {};
    // One record, for the page a notification opens.
    if (query.id !== undefined) where.id = String(query.id);
    if (status) where.status = status;
    if (paymentStatus) where.paymentStatus = paymentStatus;
    // The admin pages: active orders, sales history (shipped), returns, cancelled. An unknown view matches nothing.
    const views: Record<string, OrderStatus[]> = { active: [...ACTIVE_STATUSES], sales: [...SALE_STATUSES], returns: ['RETURNED'], cancelled: ['CANCELLED'], shipping: ['SHIPPED'] };
    if (view) where.status = { in: views[String(view)] ?? [] };
    // Branch pickup or shipping company; any other value matches nothing.
    if (fulfillment !== undefined) where.fulfillmentMethod = fulfillment === 'PICKUP' || fulfillment === 'DELIVERY' ? fulfillment : { in: [] };
    // Whether staff opened the confirmation on WhatsApp; any other value matches nothing.
    if (whatsapp !== undefined) {
      const mark = { note: ORDER_WHATSAPP_CONFIRM_NOTE };
      if (whatsapp === 'confirmed') where.statusHistory = { some: mark };
      else if (whatsapp === 'pending') where.statusHistory = { none: mark };
      else where.id = { in: [] };
    }
    // Orders placed between two Cairo days (both included), the same day rule as the dashboard.
    const placed = cairoCreatedAtFilter(from, to);
    if (placed) where.createdAt = placed;
    if (profileId) where.customerId = profileId;
    if (customerId) {
      // Admin filter: customerId is a user id. An unresolvable id must match nothing,
      // never fall through to an unfiltered query.
      const profile = await this.prisma.customerProfile.findUnique({ where: { userId: customerId } });
      where.customerId = profile?.id ?? '__no_match__';
    }
    const { skip, take, page: pageNo, limit: pageSize } = pageParams(page, limit, 20);
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: { items: { include: { product: { include: { translations: true } } } }, customer: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.order.count({ where }),
    ]);
    // Staff lists also say whether the confirmation was opened on WhatsApp; a customer's own list does not carry it.
    return { items: profileId ? items : await this.withWhatsApp(items), total, page: pageNo, limit: pageSize };
  }

  /** Adds whatsappConfirmedAt / whatsappConfirmedBy (the staff member's name) from the history line markWhatsAppConfirmed() leaves. */
  private async withWhatsApp<T extends { id: string }>(rows: T[]) {
    if (rows.length === 0) return rows.map((r) => ({ ...r, whatsappConfirmedAt: null as Date | null, whatsappConfirmedBy: null as string | null }));
    const lines = await this.prisma.orderStatusHistory.findMany({ where: { orderId: { in: rows.map((r) => r.id) }, note: ORDER_WHATSAPP_CONFIRM_NOTE }, orderBy: { createdAt: 'desc' }, select: { orderId: true, createdAt: true, changedBy: true } });
    const ids = [...new Set(lines.map((l) => l.changedBy).filter((x): x is string => Boolean(x)))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, firstName: true, lastName: true } }) : [];
    const nameOf = new Map(users.map((u) => [u.id, [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email.split('@')[0]]));
    const first = new Map(lines.map((l) => [l.orderId, l] as const)); // the oldest line wins (the list is newest first)
    return rows.map((r) => {
      const l = first.get(r.id);
      return { ...r, whatsappConfirmedAt: l?.createdAt ?? null, whatsappConfirmedBy: l?.changedBy ? nameOf.get(l.changedBy) ?? null : null };
    });
  }

  /**
   * Records that staff opened the order confirmation on WhatsApp. Once only (one conditional INSERT); a repeat is not an error,
   * the button can reopen the message and the first mark stays. Only while the order is still open (not shipped or closed).
   */
  async markWhatsAppConfirmed(id: string, userId?: string) {
    // The row lock makes simultaneous clicks take turns, so the NOT EXISTS check below sees the first click's line.
    const added = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
      return tx.$executeRaw`
      INSERT INTO "OrderStatusHistory" ("id", "orderId", "status", "note", "changedBy", "createdAt")
      SELECT ${randomUUID()}, o."id", o."status", ${ORDER_WHATSAPP_CONFIRM_NOTE}, ${userId ?? null}, NOW()
      FROM "Order" o
      WHERE o."id" = ${id}
        AND o."status" IN ('CONFIRMED', 'PENDING_PAYMENT')
        AND NOT EXISTS (SELECT 1 FROM "OrderStatusHistory" h WHERE h."orderId" = o."id" AND h."note" = ${ORDER_WHATSAPP_CONFIRM_NOTE})`;
    });
    if (added === 0) {
      const o = await this.prisma.order.findUnique({ where: { id }, select: { status: true } });
      if (!o) throw new NotFoundException('Order not found');
      if (o.status !== 'CONFIRMED' && o.status !== 'PENDING_PAYMENT') throw new ConflictException(`A ${o.status} order is not confirmed on WhatsApp`);
    }
    return { id, whatsappConfirmed: true, first: added > 0 };
  }

  /**
   * What a customer sees after ordering. Allowed for the account that owns the order, for staff, and for anyone
   * holding the order's confirmation token (guests). Everyone else gets 404, the same as for an order that does not
   * exist, so ids cannot be probed. Only a safe summary is returned: no payment records, notes or customer profile.
   */
  async getConfirmation(id: string, viewer: { id: string; roles?: string[] } | null, token?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        customer: { select: { userId: true } },
        items: { include: { product: { select: { sku: true, translations: { select: { locale: true, name: true } } } } } },
      },
    });
    const owner = Boolean(viewer && order?.customer?.userId && order.customer.userId === viewer.id);
    const allowed = confirmationTokenMatches(id, token) || (viewer !== null && isStaff(viewer.roles)) || owner;
    if (!order || !allowed) throw new NotFoundException('Order not found');
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      fulfillmentMethod: order.fulfillmentMethod,
      deliveryAddress: order.deliveryAddress,
      subtotal: order.subtotal,
      tax: order.tax,
      shippingFee: order.shippingFee,
      shippingPending: order.shippingPending,
      total: order.total,
      createdAt: order.createdAt,
      items: order.items.map((i) => ({
        sku: i.product.sku,
        translations: i.product.translations,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        subtotal: i.subtotal,
      })),
    };
  }

  /**
   * Order tracking for people without an account: the order number plus the phone used when ordering. Order numbers
   * are built from the time, so they can be guessed; the phone is the second factor, and the route is rate limited.
   * A wrong number, a wrong phone and a missing order all answer the same 404, so nothing can be probed.
   * Only a summary and the status dates go back: no notes, payment records, staff names or contact details.
   */
  async track(orderNumber: string, phone: string) {
    const wanted = phoneKey(phone);
    const order = wanted
      ? await this.prisma.order.findUnique({
          where: { orderNumber: orderNumber.trim().toUpperCase() },
          include: {
            customer: { select: { phone: true } },
            items: { include: { product: { select: { sku: true, translations: { select: { locale: true, name: true } } } } } },
            statusHistory: { where: { OR: [{ note: null }, { note: { not: ORDER_WHATSAPP_CONFIRM_NOTE } }] }, select: { status: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
          },
        })
      : null;
    const matches = order && (phoneKey(order.guestPhone) === wanted || phoneKey(order.customer?.phone) === wanted);
    if (!order || !matches) throw new NotFoundException('No order found with these details');
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      fulfillmentMethod: order.fulfillmentMethod,
      shippingFee: order.shippingFee,
      shippingPending: order.shippingPending,
      total: order.total,
      createdAt: order.createdAt,
      items: order.items.map((i) => ({ sku: i.product.sku, translations: i.product.translations, quantity: i.quantity })),
      history: order.statusHistory,
    };
  }

  async getConfirmationTemplate() {
    const row = await this.prisma.systemSetting.findUnique({ where: { key: ORDER_CONFIRMATION_TEMPLATE_KEY } });
    const saved = typeof row?.value === 'string' && row.value.trim() ? row.value : null;
    return { template: saved ?? DEFAULT_ORDER_CONFIRMATION_TEMPLATE, isDefault: saved === null, defaultTemplate: DEFAULT_ORDER_CONFIRMATION_TEMPLATE };
  }

  async setConfirmationTemplate(template: string, userId?: string) {
    await this.prisma.systemSetting.upsert({
      where: { key: ORDER_CONFIRMATION_TEMPLATE_KEY },
      update: { value: template, updatedBy: userId },
      create: { key: ORDER_CONFIRMATION_TEMPLATE_KEY, value: template, updatedBy: userId },
    });
    return this.getConfirmationTemplate();
  }

  async resetConfirmationTemplate() {
    await this.prisma.systemSetting.deleteMany({ where: { key: ORDER_CONFIRMATION_TEMPLATE_KEY } });
    return this.getConfirmationTemplate();
  }

  async getOrder(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: { include: { product: { include: { translations: true, images: true } } } }, customer: true, payments: true, statusHistory: true, shipment: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    const [withWa] = await this.withWhatsApp([order]);
    return withWa;
  }

  async updateStatus(id: string, status: OrderStatus, note?: string, userId?: string) {
    await this.transition(id, status, { note, userId });
    return this.getOrder(id);
  }

  /**
   * Records a payment result. PAID and FAILED only touch the payment (the order's status is the workflow's business: a paid
   * order is not complete until staff complete it). REFUNDED and CANCELLED go through the state machine like a status change.
   */
  async markPayment(orderId: string, status: PaymentStatus, providerRef?: string, userId?: string) {
    switch (status) {
      case 'PAID':
      case 'FAILED':
        await this.prisma.$transaction(async (tx) => {
          const order = await tx.order.findUnique({ where: { id: orderId } });
          if (!order) throw new NotFoundException('Order not found');
          if (order.status === 'CANCELLED' || order.status === 'REFUNDED') throw new ConflictException('This order is closed');
          if (status === 'FAILED' && !['CONFIRMED', 'PENDING_PAYMENT'].includes(order.status)) throw new ConflictException('Only an unpaid order can have a failed payment');
          const claimed = await tx.order.updateMany({ where: { id: orderId, status: order.status, paymentStatus: { in: ['PENDING', 'FAILED'] } }, data: { paymentStatus: status } });
          if (claimed.count !== 1) throw new ConflictException(status === 'PAID' ? 'The payment was already recorded' : 'Only an unpaid order can have a failed payment');
          await tx.payment.updateMany({ where: { orderId }, data: { status, ...(providerRef ? { providerRef } : {}) } });
          await tx.orderStatusHistory.create({ data: { orderId, status: order.status, note: status === 'PAID' ? 'Payment confirmed' : 'Payment failed', changedBy: userId } });
        });
        break;
      case 'REFUNDED':
        // Staff record that a paid order's money went back (after a cancel or a return). The order itself stays as it is.
        await this.prisma.$transaction(async (tx) => {
          const order = await tx.order.findUnique({ where: { id: orderId } });
          if (!order) throw new NotFoundException('Order not found');
          if (order.status !== 'CANCELLED' && order.status !== 'RETURNED') throw new ConflictException('Only a cancelled or returned order can be refunded');
          const claimed = await tx.order.updateMany({ where: { id: orderId, status: order.status, paymentStatus: 'PAID' }, data: { paymentStatus: 'REFUNDED' } });
          if (claimed.count !== 1) throw new ConflictException('Only a paid order can be refunded, once');
          await tx.payment.updateMany({ where: { orderId }, data: { status: 'REFUNDED', ...(providerRef ? { providerRef } : {}) } });
          await tx.orderStatusHistory.create({ data: { orderId, status: order.status, note: 'Payment refunded', changedBy: userId } });
        });
        break;
      case 'CANCELLED':
        await this.transition(orderId, 'CANCELLED', { note: 'Payment cancelled', userId, providerRef });
        break;
      default:
        throw new BadRequestException('Unsupported payment status');
    }
    return this.getOrder(orderId);
  }

  /**
   * The only place an order's status changes. One transaction: the order is claimed with a conditional update on its
   * status AND its reservation flag (a concurrent or repeated request finds it already moved and gets 409), the reservation
   * is consumed (shipped) or released (cancelled) with atomic statements exactly once, and the change is written to the
   * history with who and when. Paying is separate: cancelling an already paid order keeps it PAID and says a refund is due.
   */
  private async transition(id: string, to: OrderStatus, opts: { note?: string; userId?: string; providerRef?: string }) {
    const result = await this.prisma.$transaction(async (tx) => {
      const crossed: { sku: string; left: number }[] = [];
      const order = await tx.order.findUnique({ where: { id }, include: { items: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (!canTransition(order.status, to)) {
        throw new ConflictException(`An order that is ${order.status} cannot become ${to}`);
      }
      // Delivery orders go through the shipping company; branch pickup orders are handed over directly.
      if (to === 'SHIPPED' && order.fulfillmentMethod === 'PICKUP') throw new ConflictException('A branch pickup order is not shipped: mark it delivered');
      if (to === 'DELIVERED' && order.status !== 'SHIPPED' && order.fulfillmentMethod !== 'PICKUP') throw new ConflictException('A delivery order must be shipped before it is delivered');

      // Payment is separate from the workflow: only cancelling an unpaid order closes its payment; a paid one keeps PAID and
      // is flagged as needing a refund (never marked refunded here).
      let paymentStatus: PaymentStatus | undefined;
      const refundDue = (to === 'CANCELLED' || to === 'RETURNED') && order.paymentStatus === 'PAID';
      if (to === 'CANCELLED' && !refundDue) paymentStatus = 'CANCELLED';

      const now = new Date();
      const effect = stockEffect(order.status, to, order.stockHeld);
      const claimed = await tx.order.updateMany({
        where: { id, status: order.status, stockHeld: order.stockHeld },
        data: {
          status: to,
          ...(paymentStatus ? { paymentStatus } : {}),
          ...(order.stockHeld && (to === 'SHIPPED' || to === 'DELIVERED' || to === 'CANCELLED') ? { stockHeld: false } : {}),
          // A pickup order handed over directly is a sale on that day, so it also gets the shipping time revenue reads.
          ...(to === 'SHIPPED' || (to === 'DELIVERED' && order.status !== 'SHIPPED') ? { shippedAt: now, shippedBy: opts.userId ?? null } : {}),
          ...(to === 'DELIVERED' ? { deliveredAt: now, deliveredBy: opts.userId ?? null } : {}),
          ...(to === 'RETURNED' ? { returnedAt: now, returnedBy: opts.userId ?? null } : {}),
          ...(to === 'CANCELLED' ? { cancelledAt: now, cancelledBy: opts.userId ?? null } : {}),
        },
      });
      if (claimed.count !== 1) throw new ConflictException('The order was changed by someone else; reload and try again');

      if (effect !== 'none') {
        const lines = [...order.items].sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
        for (const line of lines) {
          const moved = await this.moveStock(tx, effect, line.productId, line.quantity, order.orderNumber, opts.userId);
          if (moved) crossed.push(moved);
        }
      }
      if (paymentStatus) {
        await tx.payment.updateMany({
          where: { orderId: id },
          data: { status: paymentStatus, ...(opts.providerRef ? { providerRef: opts.providerRef } : {}) },
        });
      }
      const note = refundDue ? [opts.note, 'Refund required: the order was already paid'].filter(Boolean).join(' · ') : opts.note;
      await tx.orderStatusHistory.create({ data: { orderId: id, status: to, note, changedBy: opts.userId } });
      return { crossed, refundDue, orderNumber: order.orderNumber, to };
    });
    for (const part of result.crossed) {
      await this.notifications.notifyStaff({ type: 'LOW_STOCK', title: 'Low stock', body: `${part.sku}: ${part.left} left`, data: { sku: part.sku } });
    }
    if (result.refundDue) {
      await this.notifications.notifyStaff({ type: 'SYSTEM', title: 'Refund required', body: `${result.orderNumber} was ${result.to === 'RETURNED' ? 'returned' : 'cancelled'} after payment`, data: { orderId: id } });
    }
  }

  /**
   * Cancels orders that were confirmed but never paid within the configured time (SystemSetting `orderExpiryHours`, default
   * 24, 0 = off), which releases their reservations. Each one goes through the same transition as a manual cancel, so a
   * concurrent staff action just makes that order a 409 that is skipped. Delivery orders still waiting for a shipping fee are left alone.
   * Returns how many were cancelled.
   */
  async expireUnpaidOrders(now = new Date(), batch = 100): Promise<number> {
    const stored = await this.prisma.systemSetting.findUnique({ where: { key: ORDER_EXPIRY_SETTING } });
    const hours = expiryHours(stored?.value);
    if (hours === 0) return 0;
    const overdue = await this.prisma.order.findMany({
      where: {
        status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] }, // not yet taken up by staff (PROCESSING is never auto-cancelled)
        stockHeld: true,
        paymentStatus: { in: ['PENDING', 'FAILED'] },
        createdAt: { lt: expiryCutoff(now, hours) },
        NOT: { fulfillmentMethod: 'DELIVERY', shippingPending: true },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: batch,
    });
    let cancelled = 0;
    for (const { id } of overdue) {
      try {
        await this.transition(id, 'CANCELLED', { note: `Cancelled automatically: not paid within ${hours} hours` });
        cancelled++;
      } catch (e) {
        if (!(e instanceof ConflictException || e instanceof NotFoundException)) throw e;
      }
    }
    if (cancelled > 0) {
      await this.notifications.notifyStaff({ type: 'SYSTEM', title: 'Unpaid orders cancelled', body: `${cancelled} unpaid order(s) were cancelled and their stock released` });
    }
    return cancelled;
  }

  /** Atomic stock change for one order line plus its movement record. A mismatch rolls the whole order change back. */
  private async moveStock(
    tx: Prisma.TransactionClient,
    effect: Exclude<StockEffect, 'none'>,
    productId: string,
    quantity: number,
    reference: string,
    userId?: string,
  ): Promise<{ sku: string; left: number } | null> {
    const inv = await tx.inventory.findUnique({ where: { productId }, include: { product: { select: { sku: true } } } });
    if (!inv) throw new ConflictException('A product in this order has no stock record');
    let updated: number;
    if (effect === 'consume') {
      updated = await tx.$executeRaw`
        UPDATE "Inventory"
        SET "reserved" = "reserved" - ${quantity}, "stock" = "stock" - ${quantity}, "updatedAt" = NOW() AT TIME ZONE 'UTC'
        WHERE "productId" = ${productId} AND "reserved" >= ${quantity} AND "stock" >= ${quantity}`;
    } else if (effect === 'release') {
      updated = await tx.$executeRaw`
        UPDATE "Inventory"
        SET "reserved" = "reserved" - ${quantity}, "updatedAt" = NOW() AT TIME ZONE 'UTC'
        WHERE "productId" = ${productId} AND "reserved" >= ${quantity}`;
    } else {
      updated = await tx.$executeRaw`
        UPDATE "Inventory"
        SET "stock" = "stock" + ${quantity}, "updatedAt" = NOW() AT TIME ZONE 'UTC'
        WHERE "productId" = ${productId}`;
    }
    if (updated !== 1) throw new ConflictException('Stock for this order is out of sync; adjust it manually first');
    const type = effect === 'consume' ? 'OUT' : effect === 'release' ? 'RELEASE' : 'IN';
    await tx.inventoryMovement.create({ data: { inventoryId: inv.id, type, quantity, reference, note: effect, createdBy: userId } });
    // Selling stock down past its low-stock level is reported once, at the moment it crosses.
    const left = inv.stock - quantity;
    // A part whose warning is ignored is reported only when it runs out.
    const level = inv.lowStockIgnored ? 0 : inv.lowStockThreshold;
    return effect === 'consume' && inv.stock > level && left <= level ? { sku: inv.product.sku, left } : null;
  }
}
