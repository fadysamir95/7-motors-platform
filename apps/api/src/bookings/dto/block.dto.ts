import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** Appointments are hourly, so a blocked range starts and ends on a whole hour inside the booking window. */
const WHOLE_HOUR = /^(0[89]|1[0-9]|20):00$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Closes a day, or the hours from `from` up to (not including) `to`, for new appointments. Leave both hours out for the whole day. */
export class CreateBlockDto {
  @Matches(DATE, { message: 'date must be in YYYY-MM-DD format' }) date: string;
  @IsOptional() @Matches(WHOLE_HOUR, { message: 'from must be a whole hour like 12:00' }) from?: string;
  @IsOptional() @Matches(WHOLE_HOUR, { message: 'to must be a whole hour like 14:00' }) to?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) reason?: string;
  /** Block even though active bookings already sit in that time (they are not cancelled). */
  @IsOptional() @IsBoolean() confirm?: boolean;
}

/** One-slot form kept for the older block-slot route. */
export class BlockSlotDto {
  @Matches(DATE, { message: 'date must be in YYYY-MM-DD format' }) date: string;
  @Matches(WHOLE_HOUR, { message: 'startTime must be a whole hour like 12:00' }) startTime: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) reason?: string;
}

export class RemoveBlockQueryDto {
  @Matches(DATE, { message: 'date must be in YYYY-MM-DD format' }) date: string;
  @IsOptional() @Matches(WHOLE_HOUR, { message: 'from must be a whole hour like 12:00' }) from?: string;
  @IsOptional() @Matches(WHOLE_HOUR, { message: 'to must be a whole hour like 14:00' }) to?: string;
}
