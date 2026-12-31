import { BookingStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsIn, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class UpdateBookingStatusDto {
  @IsEnum(BookingStatus) status: BookingStatus;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class CompleteBookingDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export const BOOKING_SCOPES = ['today', 'upcoming', 'completed', 'all'] as const;

/** The staff list: a scope (today and upcoming show only bookings that still need attention), a status, a day, a search. */
export class ListBookingsQueryDto {
  @IsOptional() @IsIn(BOOKING_SCOPES) scope?: (typeof BOOKING_SCOPES)[number];
  @IsOptional() @IsEnum(BookingStatus) status?: BookingStatus;
  @IsOptional() @Matches(DAY, { message: 'date must be in YYYY-MM-DD format' }) date?: string;
  @IsOptional() @IsString() @MaxLength(80) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) limit?: number;
}

export class BookingSummaryQueryDto {
  @IsOptional() @Matches(DAY, { message: 'date must be in YYYY-MM-DD format' }) date?: string;
}

/** How long after the last visit a customer counts as due for the next maintenance. */
export class DueMaintenanceQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(24) months?: number;
}
