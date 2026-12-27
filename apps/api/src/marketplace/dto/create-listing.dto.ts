import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { normalizeEgyptMobile } from '../../orders/phone';

export const LISTING_TRANSMISSIONS = ['Manual', 'Automatic'] as const;
export const LISTING_FUELS = ['Petrol', 'Diesel'] as const;
/**
 * What the seller says about the car's body. "Factory" (fully original) stands alone; the other three can be combined.
 * A listing stores them in one string, comma-separated in this order (the `condition` column was never an enum, so no
 * migration): older listings still hold Excellent / Good / Fair and keep showing.
 */
export const CONDITION_FLAGS = ['ExteriorPaint', 'InteriorPaint', 'Accidents'] as const;
export const LISTING_CONDITIONS = [
  'Factory',
  'ExteriorPaint',
  'InteriorPaint',
  'Accidents',
  'ExteriorPaint,InteriorPaint',
  'ExteriorPaint,Accidents',
  'InteriorPaint,Accidents',
  'ExteriorPaint,InteriorPaint,Accidents',
] as const;

/** Puts a typed condition in the stored order and drops repeats, so "Accidents,ExteriorPaint" and "ExteriorPaint,Accidents" are the same. */
export function normalizeCondition(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const order = ['Factory', ...CONDITION_FLAGS] as string[];
  const parts = [...new Set(value.split(',').map((p) => p.trim()).filter(Boolean))];
  const rank = (p: string) => (order.includes(p) ? order.indexOf(p) : order.length);
  return parts.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b)).join(',');
}

/** The car's trim level, lowest to highest (first, second, third, top). */
export const LISTING_TRIM_LEVELS = ['FIRST', 'SECOND', 'THIRD', 'TOP'] as const;
export const LISTING_COLORS = ['white', 'black', 'silver', 'gray', 'red', 'blue', 'green', 'yellow', 'orange', 'brown', 'beige', 'gold', 'other'] as const;

/**
 * The fields of a new car listing. It arrives as multipart form data next to the photos (five to ten), so every value is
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

  @Transform(({ value }) => normalizeCondition(value))
  @IsIn(LISTING_CONDITIONS)
  condition: (typeof LISTING_CONDITIONS)[number];

  @IsIn(LISTING_COLORS)
  color: (typeof LISTING_COLORS)[number];

  /** Any usual way of writing an Egyptian mobile; stored as 01XXXXXXXXX and shown to staff only. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(2) @MaxLength(80)
  sellerName: string;

  /** The traffic (licensing) unit the car is registered at, typed by the seller. Public, like the viewing address. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(2) @MaxLength(80)
  trafficUnit: string;

  @IsIn(LISTING_TRIM_LEVELS)
  trimLevel: (typeof LISTING_TRIM_LEVELS)[number];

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
