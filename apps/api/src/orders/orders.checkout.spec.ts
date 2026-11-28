import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CheckoutDto } from './dto/checkout.dto';

const dto = { paymentMethod: 'CASH', fulfillmentMethod: 'PICKUP', guestName: 'Guest', guestPhone: '01000000000' } as CheckoutDto;

describe('OrdersService.checkout cart lookup', () => {
  const build = () => {
    const prisma = { cart: { findFirst: jest.fn().mockResolvedValue(null) }, payment: { findUnique: jest.fn() } };
    return { prisma, service: new OrdersService(prisma as never, {} as never, { notifyStaff: jest.fn() } as never) };
  };

  // An undefined filter in Prisma means "no filter": it would hand back the first cart in the table, somebody else's.
  it.each([
    ['no account and no session', undefined, undefined],
    ['an empty session', undefined, ''],
  ])('never queries for a cart with %s', async (_label, userId, sessionId) => {
    const { prisma, service } = build();
    await expect(service.checkout(userId, dto, sessionId)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.cart.findFirst).not.toHaveBeenCalled();
  });

  it('looks the cart up by the guest session when there is no account', async () => {
    const { prisma, service } = build();
    await expect(service.checkout(undefined, dto, 'a'.repeat(43))).rejects.toBeInstanceOf(BadRequestException); // the mock has no cart
    expect(prisma.cart.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { sessionId: 'a'.repeat(43) } }));
  });

  it('looks the cart up by the account, ignoring a session', async () => {
    const { prisma, service } = build();
    await expect(service.checkout('user-1', dto, 'a'.repeat(43))).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.cart.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'user-1' } }));
  });
});
