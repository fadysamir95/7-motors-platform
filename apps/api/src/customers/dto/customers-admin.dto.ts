import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

/** The customers list: everybody by default, `q` narrows it, `page`/`limit` page it (limit capped at 50). */
export class ListCustomersDto {
  @IsOptional() @IsString() @MaxLength(80) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

export class SearchCustomersDto {
  @IsString() @MinLength(2) @MaxLength(80) q: string;
}

/**
 * A customer is identified by a key the search hands out: the last ten digits of a phone number, a profile without a
 * phone ("p:<id>"), or a single record whose phone cannot be compared ("order:<id>", "booking:<id>").
 */
export class CustomerHistoryDto {
  @IsString() @Matches(/^(\d{7,10}|(p|order|booking):[0-9a-f-]{36})$/, { message: 'key is not a customer key' }) key: string;
}
