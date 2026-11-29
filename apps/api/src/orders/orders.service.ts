import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { pageParams } from '../common/paging';
import { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import { canTransition, StockEffect, stockEffect } from './order-state';
import { confirmationToken, confirmationTokenMatches } from './order-token';
import { isStaff } from '../auth/staff-roles';
import { NotificationsService } from '../notifications/notifications.service';
import { phoneKey } from './phone';
import { effectivePrice } from '../catalog/pricing';
import { PrismaService } from '../prisma/prisma.service';
import { CheckoutDto } from './dto/checkout.dto';
import { CustomersService } from '../customers/customers.service';

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private customers: CustomersService,
    private notifications: NotificationsService,
  ) {}

  async checkout(userId: string | undefined, dto: CheckoutDto, sessionId?: string) {
    // idempotency
    if (dto.idempotencyKey) {
      const existing = await this.prisma.payment.findUnique({ where: { idempotencyKey: dto.idempotencyKey } });
      if (existing) {
        const order = await this.prisma.order.findFirst({ where: { payments: { some: { id: existing.id } } }, include: { items: true } });
        return order && { ...order, confirmationToken: confirmationToken(order.id) };
      }
    }

    // get cart
    // The cart belongs to the account, or to the guest session sent in the header. With neither there is no cart:
    // an undefined filter would match somebody else's.
    if (!userId && !(typeof sessionId === 'string' && sessionId.length > 0)) throw new BadRequestException('Cart is empty');
    const cart = await this.prisma.cart.findFirst({
      where: userId ? { userId } : { sessionId },
      include: { items: { include: { product: { include: { inventory: true } } } } },
    });
    if (!cart || cart.items.length === 0) throw new BadRequestException('Cart is empty');

    // validate stock & prices
    for (const item of cart.items) {
      const inv = item.product.inventory;
      if (!inv || inv.stock - inv.reserved < item.quantity) {
        throw new BadRequestException(`Insufficient stock for ${item.product.sku}`);
      }
    }

    // The price is decided here, from the catalog: the sale price when there is a valid one. Exact decimal arithmetic.
    const lines = cart.items.map((i) => {
      const unit = effectivePrice(i.product.price, i.product.salePrice);
      return { productId: i.productId, quantity: i.quantity, unit, amount: unit.times(i.quantity) };
    });
    const subtotal = lines.reduce((sum, l) => sum.plus(l.amount), new Prisma.Decimal(0));
    const tax = new Prisma.Decimal(0);
    const shippingFee = new Prisma.Decimal(0);
    const total = subtotal.plus(tax).plus(shippingFee);

    const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const order = await this.prisma.$transaction(async (tx) => {
      // Reserve stock atomically. Items are processed in a stable order so that two checkouts touching the
      // same products always take row locks in the same sequence (no deadlocks).
      const items = [...cart.items].sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
      for (const item of items) {
        await this.reserveStock(tx, item.productId, item.quantity, item.product.sku);
      }

      const createdOrder = await tx.order.create({
        data: {
          orderNumber,
          customerId: userId ? (await this.getCustomerId(userId)) : undefined,
          guestName: dto.guestName,
          guestPhone: dto.guestPhone,
          status: 'PENDING_PAYMENT',
          paymentStatus: 'PENDING',
          paymentMethod: dto.paymentMethod as any,
          fulfillmentMethod: dto.fulfillmentMethod as any,
          deliveryAddress: dto.deliveryAddress,
          notes: dto.notes,
          subtotal,
          tax,
          shippingFee,
          total,
          items: {
            create: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unit, subtotal: l.amount })),
          },
        },
        include: { items: true },
      });

      await tx.payment.create({
        data: {
          orderId: createdOrder.id,
          method: dto.paymentMethod as any,
          status: 'PENDING',
          amount: total,
          idempotencyKey: dto.idempotencyKey,
        },
      });

      await tx.orderStatusHistory.create({
        data: { orderId: createdOrder.id, status: 'PENDING_PAYMENT', note: 'Order created' },
      });

      // clear cart
      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

      return createdOrder;
    });

    await this.notifications.notifyStaff({
      type: 'ORDER_CREATED',
      title: 'New order',
      body: `${order.orderNumber} · ${order.total} EGP`,
      data: { orderId: order.id },
    });
    return { ...order, confirmationToken: confirmationToken(order.id) };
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
    const { status, paymentStatus, customerId, profileId, page = 1, limit = 20 } = query;
    const where: any = {};
    if (status) where.status = status;
    if (paymentStatus) where.paymentStatus = paymentStatus;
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
    return { items, total, page: pageNo, limit: pageSize };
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
            statusHistory: { select: { status: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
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
      total: order.total,
      createdAt: order.createdAt,
      items: order.items.map((i) => ({ sku: i.product.sku, translations: i.product.translations, quantity: i.quantity })),
      history: order.statusHistory,
    };
  }

  async getOrder(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: { include: { product: { include: { translations: true, images: true } } } }, customer: true, payments: true, statusHistory: true, shipment: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async updateStatus(id: string, status: OrderStatus, note?: string, userId?: string) {
    await this.transition(id, status, { note, userId });
    return this.getOrder(id);
  }

  /** Records a payment result. PAID/REFUNDED/CANCELLED go through the same state machine as a status change. */
  async markPayment(orderId: string, status: PaymentStatus, providerRef?: string, userId?: string) {
    switch (status) {
      case 'PAID':
        await this.transition(orderId, 'PAID', { note: 'Payment confirmed', userId, providerRef });
        break;
      case 'REFUNDED':
        await this.transition(orderId, 'REFUNDED', { note: 'Payment refunded', userId, providerRef });
        break;
      case 'CANCELLED':
        await this.transition(orderId, 'CANCELLED', { note: 'Payment cancelled', userId, providerRef });
        break;
      case 'FAILED':
        await this.prisma.$transaction(async (tx) => {
          const order = await tx.order.findUnique({ where: { id: orderId } });
          if (!order) throw new NotFoundException('Order not found');
          if (order.status !== 'PENDING_PAYMENT') throw new ConflictException('Only an unpaid order can have a failed payment');
          await tx.payment.updateMany({ where: { orderId }, data: { status: 'FAILED', providerRef } });
          await tx.order.update({ where: { id: orderId }, data: { paymentStatus: 'FAILED' } });
        });
        break;
      default:
        throw new BadRequestException('Unsupported payment status');
    }
    return this.getOrder(orderId);
  }

  /**
   * The only place an order's status changes. One transaction: the order is claimed with a conditional update
   * (a concurrent or repeated request finds the status already moved and gets 409), then stock is adjusted
   * with atomic statements and the change is written to the history.
   */
  private async transition(id: string, to: OrderStatus, opts: { note?: string; userId?: string; providerRef?: string }) {
    const low = await this.prisma.$transaction(async (tx) => {
      const crossed: { sku: string; left: number }[] = [];
      const order = await tx.order.findUnique({ where: { id }, include: { items: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (!canTransition(order.status, to)) {
        throw new ConflictException(`An order that is ${order.status} cannot become ${to}`);
      }

      let paymentStatus: PaymentStatus | undefined;
      if (to === 'PAID') paymentStatus = 'PAID';
      else if (to === 'CANCELLED' || to === 'REFUNDED') paymentStatus = order.paymentStatus === 'PAID' ? 'REFUNDED' : 'CANCELLED';

      const claimed = await tx.order.updateMany({
        where: { id, status: order.status },
        data: { status: to, ...(paymentStatus ? { paymentStatus } : {}) },
      });
      if (claimed.count !== 1) throw new ConflictException('The order was changed by someone else; reload and try again');

      const effect = stockEffect(order.status, to);
      if (effect !== 'none') {
        const lines = [...order.items].sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
        for (const line of lines) {
          const result = await this.moveStock(tx, effect, line.productId, line.quantity, order.orderNumber, opts.userId);
          if (result) crossed.push(result);
        }
      }
      if (paymentStatus) {
        await tx.payment.updateMany({
          where: { orderId: id },
          data: { status: paymentStatus, ...(opts.providerRef ? { providerRef: opts.providerRef } : {}) },
        });
      }
      await tx.orderStatusHistory.create({ data: { orderId: id, status: to, note: opts.note, changedBy: opts.userId } });
      return crossed;
    });
    for (const part of low) {
      await this.notifications.notifyStaff({ type: 'LOW_STOCK', title: 'Low stock', body: `${part.sku}: ${part.left} left`, data: { sku: part.sku } });
    }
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
    return effect === 'consume' && inv.stock > inv.lowStockThreshold && left <= inv.lowStockThreshold ? { sku: inv.product.sku, left } : null;
  }
}
