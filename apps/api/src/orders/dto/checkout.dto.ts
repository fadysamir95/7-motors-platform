import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { normalizeEgyptMobile } from '../phone';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CheckoutDto {
  @IsEnum(['CASH', 'CARD']) paymentMethod: 'CASH' | 'CARD';
  @IsEnum(['DELIVERY', 'PICKUP']) fulfillmentMethod: 'DELIVERY' | 'PICKUP';

  /** Required for a delivery. Not stored for a pickup. */
  @ValidateIf((o: CheckoutDto) => o.fulfillmentMethod === 'DELIVERY')
  @Transform(trim)
  @IsString() @MinLength(5, { message: 'deliveryAddress must be at least 5 characters' }) @MaxLength(300)
  deliveryAddress?: string;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) notes?: string;

  @Transform(trim) @IsString() @MinLength(2, { message: 'guestName must be at least 2 characters' }) @MaxLength(80) guestName: string;

  /** Any usual way of writing an Egyptian mobile; it is stored as 01XXXXXXXXX. */
  @Transform(({ value }) => normalizeEgyptMobile(value) ?? value)
  @Matches(/^01[0125]\d{8}$/, { message: 'guestPhone must be an Egyptian mobile number, like 01012345678' })
  guestPhone: string;

  /** One per order attempt (a random UUID made by the browser): repeating a request returns the same order. */
  @IsUUID() idempotencyKey: string;

  /** The products total the customer reviewed. The server never charges it: it only refuses when the real total differs. */
  @Matches(/^\d{1,10}(\.\d{1,2})?$/, { message: 'expectedSubtotal must be an amount like 1250 or 1250.50' }) expectedSubtotal: string;
}

/** Staff enter the delivery fee once it has been worked out. The server recalculates the total. */
export class SetShippingDto {
  @Matches(/^\d{1,6}(\.\d{1,2})?$/, { message: 'shippingFee must be an amount like 60 or 60.50' }) shippingFee: string;
}
