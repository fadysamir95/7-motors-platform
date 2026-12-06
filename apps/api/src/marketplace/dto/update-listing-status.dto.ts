import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CarListingStatus } from '@prisma/client';
import { LISTING_DURATIONS } from '../listing-state';

/** A moderator's status change for a car listing. */
export class UpdateListingStatusDto {
  @IsEnum(CarListingStatus)
  status: CarListingStatus;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;

  @IsOptional() @IsString() @MaxLength(500)
  rejectionReason?: string;

  /** Days the listing stays public when it is published (30 if left out). Only used when the new status is PUBLISHED. */
  @IsOptional() @Type(() => Number) @IsIn(LISTING_DURATIONS)
  days?: number;
}

/** Extends a published listing. */
export class ExtendListingDto {
  @Type(() => Number) @IsIn(LISTING_DURATIONS)
  days: number;
}
