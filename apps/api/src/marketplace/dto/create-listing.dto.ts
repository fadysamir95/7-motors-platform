import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { normalizeEgyptMobile } from '../../orders/phone';

export const LISTING_TRANSMISSIONS = ['Manual', 'Automatic'] as const;
export const LISTING_FUELS = ['Petrol', 'Diesel'] as const;
export const LISTING_CONDITIONS = ['Excellent', 'Good', 'Fair'] as const;
export const LISTING_GOVERNORATES = ['cairo', 'giza', 'alexandria', 'qalyubia', 'port-said', 'suez', 'dakahlia', 'sharqia', 'gharbia', 'monufia', 'beheira', 'kafr-el-sheikh', 'damietta', 'ismailia', 'fayoum', 'beni-suef', 'minya', 'assiut', 'sohag', 'qena', 'luxor', 'aswan', 'red-sea', 'new-valley', 'matrouh', 'north-sinai', 'south-sinai'] as const;
export const LISTING_COLORS = ['white', 'black', 'silver', 'gray', 'red', 'blue', 'green', 'yellow', 'orange', 'brown', 'beige', 'gold', 'other'] as const;

/**
 * The fields of a new car listing. It arrives as multipart form data next to the five photos, so every value is
 * a string on the wire and the numbers are converted here.
 */
export class CreateListingDto {
  @IsUUID()
  modelId: string;

  @Type(() => Number) @IsInt() @Min(1990) @Max(2100)
  year: number;

  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(1_000_000_000)
  price: number;

  @Type(() => Number) @IsInt() @Min(0) @Max(2_000_000)
  mileage: number;

  @IsIn(LISTING_TRANSMISSIONS)
  transmission: (typeof LISTING_TRANSMISSIONS)[number];

  @IsIn(LISTING_FUELS)
  fuelType: (typeof LISTING_FUELS)[number];

  @IsIn(LISTING_CONDITIONS)
  condition: (typeof LISTING_CONDITIONS)[number];

  @IsIn(LISTING_COLORS)
  color: (typeof LISTING_COLORS)[number];

  /** Any usual way of writing an Egyptian mobile; stored as 01XXXXXXXXX and shown to staff only. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(2) @MaxLength(80)
  sellerName: string;

  @IsIn(LISTING_GOVERNORATES)
  inspectionGovernorate: (typeof LISTING_GOVERNORATES)[number];

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(3) @MaxLength(200)
  inspectionAddress: string;

  @Transform(({ value }) => normalizeEgyptMobile(value) ?? value)
  @Matches(/^01[0125]\d{8}$/, { message: 'sellerPhone must be an Egyptian mobile number, like 01012345678' })
  sellerPhone: string;

  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;
}
