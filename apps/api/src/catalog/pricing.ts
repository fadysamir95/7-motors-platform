import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type Money = Prisma.Decimal | number | string;

/**
 * What a customer pays for one unit: the sale price when there is a valid one (above zero and below the price),
 * otherwise the price. A stored sale price that is not valid (for example the price was lowered below it) is
 * ignored, so a bad value can never make a part free or dearer. Decimal arithmetic, so totals are exact.
 */
export function effectivePrice(price: Money, salePrice?: Money | null): Prisma.Decimal {
  const base = new Prisma.Decimal(price);
  if (salePrice === null || salePrice === undefined) return base;
  const sale = new Prisma.Decimal(salePrice);
  return sale.gt(0) && sale.lt(base) ? sale : base;
}

/** A sale price, when given, must be above zero and below the price. */
export function assertValidSale(price: Money, salePrice: Money | null | undefined) {
  if (salePrice === null || salePrice === undefined) return;
  const sale = new Prisma.Decimal(salePrice);
  if (!(sale.gt(0) && sale.lt(new Prisma.Decimal(price)))) throw new BadRequestException('The sale price must be above zero and lower than the price');
}
