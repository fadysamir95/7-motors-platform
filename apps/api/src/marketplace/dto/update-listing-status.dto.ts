import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CarListingStatus } from '@prisma/client';

/** A moderator's status change for a car listing. */
export class UpdateListingStatusDto {
  @IsEnum(CarListingStatus)
  status: CarListingStatus;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;

  @IsOptional() @IsString() @MaxLength(500)
  rejectionReason?: string;
}
