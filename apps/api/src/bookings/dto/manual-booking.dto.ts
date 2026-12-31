import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** A visit staff record themselves: done already, or agreed with the customer outside the online slots. */
export class ManualBookingDto {
  @trim() @IsString() @MinLength(2) @MaxLength(80)
  fullName: string;

  @Matches(/^[0-9+\-\s()]{8,20}$/, { message: 'phone must be a valid phone number' })
  phone: string;

  @IsOptional() @trim() @IsString() @MaxLength(30)
  licenseNumber?: string;

  @IsOptional() @IsUUID()
  modelId?: string;

  @IsOptional() @IsInt() @Min(1950) @Max(2100)
  vehicleYear?: number;

  @IsArray() @ArrayUnique() @ArrayMaxSize(20) @IsUUID(undefined, { each: true })
  serviceTypeIds: string[];

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date: string;

  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'startTime must be HH:mm' })
  startTime: string;

  @IsBoolean()
  done: boolean;

  @IsOptional() @trim() @IsString() @MaxLength(500)
  notes?: string;
}
