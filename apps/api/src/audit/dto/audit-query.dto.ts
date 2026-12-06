import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

/** What kind of record: staff changes, refused attempts, sign-ins, failed sign-ins. Empty = everything. */
export const AUDIT_KINDS = ['changes', 'denied', 'login', 'login_failed'] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

export class AuditQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @IsString() @MaxLength(60) entityType?: string;
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsIn(AUDIT_KINDS) kind?: AuditKind;
  /** Cairo days, YYYY-MM-DD, both included. A date that is not a real day is refused with 400 by the service. */
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}
