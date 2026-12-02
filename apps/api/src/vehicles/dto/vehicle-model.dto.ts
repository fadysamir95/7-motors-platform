import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsString, IsOptional, IsBoolean, IsInt, IsUUID, Matches, MaxLength, MinLength, Min, Max } from 'class-validator';

/** A version has exactly this many photos: front, rear, side, interior, dashboard (in that order; the first is the primary one). */
export const VEHICLE_IMAGE_COUNT = 5;
/** Photos come from the upload endpoint, so only addresses it hands out are accepted (the file must also exist). */
export const VEHICLE_IMAGE_URL_RE = /^\/uploads\/vehicles\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;
export const MIN_VEHICLE_YEAR = 1950;

export class CreateVehicleModelDto {
  /** First year of production. Required for a new version. */
  @IsInt() @Min(MIN_VEHICLE_YEAR) @Max(2100) yearFrom: number;
  /** Last year of production; leave it out when the version is still produced. */
  @IsOptional() @IsInt() @Min(MIN_VEHICLE_YEAR) @Max(2100) yearTo?: number | null;
  /** Exactly five uploaded photos: front, rear, side, interior, dashboard. The first is the primary photo. */
  @IsArray() @ArrayMinSize(VEHICLE_IMAGE_COUNT) @ArrayMaxSize(VEHICLE_IMAGE_COUNT) @ArrayUnique() @Matches(VEHICLE_IMAGE_URL_RE, { each: true, message: 'each image must be a photo uploaded through /vehicles/images' }) images: string[];

  /** Lower-case letters, numbers and single dashes (logan, megane-4): it is used in links, image mapping and CSV imports. */
  @IsString() @MaxLength(40) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'slug must be lower-case letters, numbers and dashes, like megane-4' }) slug: string;
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) sortOrder?: number;
  /** Puts the model under a top-level model (Megane > Megane 3). Only one level is allowed. */
  @IsOptional() @IsUUID() parentId?: string | null;
}

/** Every field is optional on update, so a single change (like hiding a model) can be sent on its own. */
export class UpdateVehicleModelDto {
  @IsOptional() @IsInt() @Min(MIN_VEHICLE_YEAR) @Max(2100) yearFrom?: number;
  /** null clears the last year (the version is still produced). */
  @IsOptional() @IsInt() @Min(MIN_VEHICLE_YEAR) @Max(2100) yearTo?: number | null;
  /** When sent, the whole gallery is replaced and must be exactly five photos. */
  @IsOptional() @IsArray() @ArrayMinSize(VEHICLE_IMAGE_COUNT) @ArrayMaxSize(VEHICLE_IMAGE_COUNT) @ArrayUnique() @Matches(VEHICLE_IMAGE_URL_RE, { each: true, message: 'each image must be a photo uploaded through /vehicles/images' }) images?: string[];
  @IsOptional() @IsString() @MaxLength(40) @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, { message: 'slug must be lower-case letters, numbers and dashes, like megane-4' }) slug?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(10000) sortOrder?: number;
  /** Puts the model under a top-level model (Megane > Megane 3). Only one level is allowed. */
  @IsOptional() @IsUUID() parentId?: string | null;
}
