import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

/** A store search that showed nothing. The vehicle is the shopper's saved car; `filtered` says it narrowed the search. */
export class CreateSearchMissDto {
  @IsString() @MinLength(2) @MaxLength(100) q: string;
  @IsOptional() @IsUUID() modelId?: string;
  @IsOptional() @IsUUID() variantId?: string;
  @IsOptional() @IsInt() @Min(1950) @Max(2100) year?: number;
  @IsOptional() @IsBoolean() filtered?: boolean;
}

export class SearchMissesQueryDto {
  @IsOptional() @Type(() => Number) @IsIn([7, 30, 90]) days?: number;
}
