import { IsInt, IsUUID, Max, Min, ValidateIf } from 'class-validator';

/** The most of one part a single cart line can hold. */
export const MAX_CART_QUANTITY = 99;

export class AddCartItemDto {
  @IsUUID() productId: string;
  // Only a missing quantity means 1; an explicit null or anything else must be a valid number.
  @ValidateIf((o: AddCartItemDto) => o.quantity !== undefined) @IsInt() @Min(1) @Max(MAX_CART_QUANTITY) quantity?: number;
}

/** 0 removes the line. */
export class UpdateCartItemDto {
  @IsInt() @Min(0) @Max(MAX_CART_QUANTITY) quantity: number;
}
