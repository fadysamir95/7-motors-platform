import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { BrandedImageDto } from '../dto/branded-image.dto';
import { loadPartPhoto, saveGeneratedPartImage } from '../part-images';
import { BrandedConfig } from './config';
import { renderBrandedImage } from './render';
import sharp from 'sharp';

const PREVIEW_SIDE = 800;

/** Makes the 7 MOTORS promotional image of a part from the photo an admin already uploaded. Deterministic, no AI. */
@Injectable()
export class BrandedImageService {
  private readonly log = new Logger(BrandedImageService.name);

  private async render(dto: BrandedImageDto) {
    const original = await loadPartPhoto(dto.originalUrl);
    if (!original) throw new NotFoundException('The original photo was not found. Upload it again.');
    const config: BrandedConfig = {
      nameAr: dto.nameAr.trim(),
      nameEn: dto.nameEn?.trim() || undefined,
      features: dto.features.map((f) => ({ icon: f.icon, label: f.label.trim() })).filter((f) => f.label),
      scale: dto.scale,
      offsetX: dto.offsetX,
      offsetY: dto.offsetY,
      removeBackground: dto.removeBackground,
    };
    if (!config.nameAr) throw new BadRequestException('The Arabic name is required');
    try {
      return await renderBrandedImage(config, original);
    } catch (e) {
      this.log.warn(`Branded image failed: ${(e as Error).message}`);
      throw new BadRequestException('The photo could not be processed. Try again or upload another photo.');
    }
  }

  /** The same composition as the final image, smaller, as a data URL (nothing is stored). */
  async preview(dto: BrandedImageDto) {
    const { image, warnings } = await this.render(dto);
    const small = await sharp(image).resize(PREVIEW_SIDE, PREVIEW_SIDE).jpeg({ quality: 82 }).toBuffer();
    return { image: `data:image/jpeg;base64,${small.toString('base64')}`, warnings };
  }

  /** Renders at the template's full size and stores it like any part photo; the caller puts the address in the part's images. */
  async generate(dto: BrandedImageDto) {
    const { image, warnings } = await this.render(dto);
    return { url: await saveGeneratedPartImage(image), originalUrl: dto.originalUrl, warnings };
  }
}
