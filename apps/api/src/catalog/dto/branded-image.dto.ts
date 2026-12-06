import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { ICON_KEYS, IconKey } from '../branded/config';

export class BrandedFeatureDto {
  @IsIn(ICON_KEYS as unknown as string[]) icon: IconKey;
  @IsString() @MinLength(1) @MaxLength(40) label: string;
}

/** The settings of a branded image. They are also saved on the part (`Product.brandedConfig`) so the image can be edited later. */
export class BrandedConfigDto {
  @IsString() @MinLength(1) @MaxLength(80) nameAr: string;
  @IsOptional() @IsString() @MaxLength(80) nameEn?: string;
  /** Up to four; none = the brand's default four. */
  @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => BrandedFeatureDto) features: BrandedFeatureDto[];
  @IsNumber({ maxDecimalPlaces: 3 }) @Min(0.3) @Max(2) scale: number;
  @IsInt() @Min(-700) @Max(700) offsetX: number;
  @IsInt() @Min(-700) @Max(700) offsetY: number;
  @IsBoolean() removeBackground: boolean;
}

/** Only photos this API stored for parts can be used as the original (never an arbitrary address). */
export class BrandedImageDto extends BrandedConfigDto {
  @Matches(/^\/uploads\/parts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/, { message: 'originalUrl must be a part photo uploaded through this site' }) originalUrl: string;
}
