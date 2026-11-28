import { IsString, IsOptional, IsInt, IsArray, IsUUID } from 'class-validator';

export class CreateBookingDto {
  @IsString() fullName: string;
  @IsString() phone: string;
  @IsString() licenseNumber: string;
  @IsOptional() @IsUUID() modelId?: string;
  @IsOptional() @IsUUID() variantId?: string;
  @IsOptional() @IsString() vin?: string;
  @IsOptional() @IsInt() vehicleYear?: number;
  @IsArray() @IsUUID(undefined, { each: true }) serviceTypeIds: string[];
  @IsString() date: string; // YYYY-MM-DD
  @IsString() startTime: string; // HH:mm
  @IsOptional() @IsString() notes?: string;
  /** Links the booking to an order. Only honoured for that order's owner or the holder of its confirmation token. */
  @IsOptional() @IsUUID() orderId?: string;
}
