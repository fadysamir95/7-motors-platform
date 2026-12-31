import { Transform, Type } from 'class-transformer';
import { IsInt, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** A company asking 7 MOTORS for a maintenance contract for its cars. */
export class CreateMaintenanceContractDto {
  @trim() @IsString() @MinLength(2) @MaxLength(120)
  companyName: string;

  @trim() @IsString() @MinLength(2) @MaxLength(80)
  contactPerson: string;

  @Matches(/^[0-9+\-\s()]{7,20}$/, { message: 'phone must be a valid phone number' })
  phone: string;

  @Matches(/^[0-9+\-\s()]{7,20}$/, { message: 'whatsapp must be a valid phone number' })
  whatsapp: string;

  @Type(() => Number) @IsInt() @Min(1) @Max(10_000)
  carsCount: number;
}
