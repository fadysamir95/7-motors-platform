import { IsEmail, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

/** A shopper asking to be contacted when an out-of-stock part is available again. */
export class CreateStockAlertDto {
  @IsUUID()
  productId: string;

  @IsString() @MinLength(2) @MaxLength(80)
  fullName: string;

  @Matches(/^[0-9+\-\s()]{7,20}$/, { message: 'phone must be a valid phone number' })
  phone: string;

  @IsOptional() @IsEmail() @MaxLength(120)
  email?: string;
}
