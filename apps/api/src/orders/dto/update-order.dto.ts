import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { OrderStatus, PaymentStatus } from '@prisma/client';
import { REQUESTABLE_STATUSES } from '../order-state';

export class UpdateOrderStatusDto {
  @IsIn(REQUESTABLE_STATUSES)
  status: OrderStatus;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class MarkPaymentDto {
  @IsEnum(PaymentStatus)
  status: PaymentStatus;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  providerRef?: string;
}

