import { IsString, IsOptional, IsBoolean, IsInt, IsUrl, Matches, MaxLength, MinLength, Min, Max } from 'class-validator';

export class CreateVehicleModelDto {
  /** Lower-case letters, numbers and single dashes (logan, megane-4): it is used in links, image mapping and CSV imports. */
  @IsString() @MaxLength(40) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'slug must be lower-case letters, numbers and dashes, like megane-4' }) slug: string;
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(500) imageUrl?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) sortOrder?: number;
}

/** Every field is optional on update, so a single change (like hiding a model) can be sent on its own. */
export class UpdateVehicleModelDto {
  @IsOptional() @IsString() @MaxLength(40) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'slug must be lower-case letters, numbers and dashes, like megane-4' }) slug?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsUrl({ protocols: ['http', 'https'], require_protocol: true }) @MaxLength(500) imageUrl?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) sortOrder?: number;
}
