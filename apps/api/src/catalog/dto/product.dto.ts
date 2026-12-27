import {
  ArrayMaxSize, ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BrandedConfigDto } from './branded-image.dto';

/** Photos are stored as links: an absolute http(s) URL, or a path served by the web app (e.g. /images/...). */
export const IMAGE_URL_PATTERN = /^(https?:\/\/|\/(?!\/))\S+$/;
export const MIN_YEAR = 1980;
export const MAX_YEAR = 2100;

export class ProductTranslationDto {
  @IsIn(['ar', 'en']) locale: string;
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
}

export class CompatibilityDto {
  @IsUUID() modelId: string;
  @IsArray()
  @ArrayMaxSize(80)
  @IsInt({ each: true })
  @Min(MIN_YEAR, { each: true })
  @Max(MAX_YEAR, { each: true })
  years: number[];
  /**
   * Engine versions of the model this part fits. An engine that has production years gets exactly those years; an engine
   * without any (Captur) gets the `years` sent here.
   */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsUUID(undefined, { each: true }) variantIds?: string[];
}

export class CreateProductDto {
  @IsString() @MinLength(1) @MaxLength(64) sku: string;
  @IsOptional() @IsString() @MaxLength(64) partCode?: string;
  @IsOptional() @IsString() @MaxLength(64) oemReference?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsString() @MaxLength(60) countryOfOrigin?: string;
  @IsOptional() @IsString() @MaxLength(60) brand?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000) price: number;
  /** Must be above zero and below the price; null removes the sale price. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) salePrice?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() isPublished?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(2) @ValidateNested({ each: true }) @Type(() => ProductTranslationDto) translations?: ProductTranslationDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CompatibilityDto) compatibility?: CompatibilityDto[];
  /** Every part has one to three photos; the first is the cover photo. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @Matches(IMAGE_URL_PATTERN, { each: true, message: 'each image must be an http(s) URL or a /path' }) @MaxLength(500, { each: true }) images?: string[];
  /** The photo the branded image was made from, and the settings used, kept so the image can be edited later. */
  @IsOptional() @Matches(IMAGE_URL_PATTERN) @MaxLength(500) originalImageUrl?: string;
  @IsOptional() @ValidateNested() @Type(() => BrandedConfigDto) brandedConfig?: BrandedConfigDto;
  /** Opening stock for a new product. Later changes go through POST /inventory/:productId/adjust. */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) stock?: number;
  /** Warn when the stock falls to this number (default 2). */
  @IsOptional() @IsInt() @Min(0) @Max(100_000) lowStockThreshold?: number;
  /** True: no low-stock warning, the part is reported only when it is completely out of stock. */
  @IsOptional() @IsBoolean() lowStockIgnored?: boolean;
}

/** Partial update: send only what changes. Stock is not editable here (use the inventory adjustment endpoint). */
export class UpdateProductDto {
  /** null removes them (the original photo file is deleted when no part uses it). */
  @IsOptional() @Matches(IMAGE_URL_PATTERN) @MaxLength(500) originalImageUrl?: string | null;
  @IsOptional() @ValidateNested() @Type(() => BrandedConfigDto) brandedConfig?: BrandedConfigDto | null;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(64) sku?: string;
  @IsOptional() @IsString() @MaxLength(64) partCode?: string;
  @IsOptional() @IsString() @MaxLength(64) oemReference?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsString() @MaxLength(60) countryOfOrigin?: string;
  @IsOptional() @IsString() @MaxLength(60) brand?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000) price?: number;
  /** Must be above zero and below the price; null removes the sale price. */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) salePrice?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsBoolean() isPublished?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(2) @ValidateNested({ each: true }) @Type(() => ProductTranslationDto) translations?: ProductTranslationDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CompatibilityDto) compatibility?: CompatibilityDto[];
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @Matches(IMAGE_URL_PATTERN, { each: true, message: 'each image must be an http(s) URL or a /path' }) @MaxLength(500, { each: true }) images?: string[];
  @IsOptional() @IsInt() @Min(0) @Max(100_000) lowStockThreshold?: number;
  @IsOptional() @IsBoolean() lowStockIgnored?: boolean;
}

export class AdminProductsQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsIn(['active', 'inactive', 'unpublished']) status?: 'active' | 'inactive' | 'unpublished';
  @IsOptional() @IsIn(['true', 'out', 'low', 'ignored']) lowStock?: 'true' | 'out' | 'low' | 'ignored';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

/** Public catalog query. Page size is capped and sorting is limited to safe columns. */
export class ProductsQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() modelId?: string;
  /** An engine version of the model (see CompatibilityDto.variantIds). */
  @IsOptional() @IsUUID() variantId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(MIN_YEAR) @Max(MAX_YEAR) year?: number;
  @IsOptional() @IsString() @MaxLength(60) brand?: string;
  @IsOptional() @IsString() @MaxLength(60) countryOfOrigin?: string;
  @IsOptional() @IsIn(['true', 'false']) available?: 'true' | 'false';
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) minPrice?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxPrice?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsIn(['createdAt', 'updatedAt', 'price', 'popular']) sortBy?: 'createdAt' | 'updatedAt' | 'price' | 'popular';
  @IsOptional() @IsIn(['asc', 'desc']) sortOrder?: 'asc' | 'desc';
}

/** GET /products/featured: the home page rows. */
export class FeaturedQueryDto {
  @IsIn(['bestsellers', 'new']) kind: 'bestsellers' | 'new';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) limit?: number;
}

/** GET /products/offers: parts on sale, best discount first. */
export class OffersQueryDto {
  @IsOptional() @IsIn(['discount', 'price']) sort?: 'discount' | 'price';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(48) limit?: number;
}

/** GET /products/facets: categories and brands of one vehicle's parts, with counts. */
export class FacetsQueryDto {
  @IsUUID() modelId: string;
  @IsOptional() @IsUUID() variantId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(MIN_YEAR) @Max(MAX_YEAR) year?: number;
}

/** GET /products/by-ids: the parts a shopper saved as favourites (up to 50). */
export class ByIdsQueryDto {
  @IsString() @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(,[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){0,49}$/i, { message: 'ids must be 1 to 50 part ids separated by commas' }) ids: string;
}

/** GET /products/related: the part being viewed, or every part in the cart (up to 10). */
export class RelatedQueryDto {
  @IsString() @Matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(,[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){0,9}$/i, { message: 'ids must be 1 to 10 part ids separated by commas' }) ids: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(8) limit?: number;
}
