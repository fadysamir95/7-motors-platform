import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export const LISTING_TRANSMISSIONS = ['Manual', 'Automatic'] as const;
export const LISTING_FUELS = ['Petrol', 'Diesel'] as const;
export const LISTING_CONDITIONS = ['Excellent', 'Good', 'Fair'] as const;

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

  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;
}
