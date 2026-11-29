import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { BadRequestException } from '@nestjs/common';
import { MAX_IMAGE_BYTES, sniffImage, uploadDirFor } from '../vehicles/vehicle-images';

/** Car listing photos are served under this path (see UploadsController) and stored in CarListingImage.url. */
export const LISTING_IMAGE_PREFIX = '/uploads/listings/';

/** A listing needs exactly this many photos. */
export const LISTING_PHOTO_COUNT = 5;

/**
 * Checks every photo first (type from the bytes, never from the name or the declared type), and only then writes
 * them, so a bad fifth photo leaves nothing on disk. Returns the addresses in the same order.
 */
export async function saveListingImages(buffers: Buffer[]): Promise<string[]> {
  if (buffers.length !== LISTING_PHOTO_COUNT) throw new BadRequestException(`Exactly ${LISTING_PHOTO_COUNT} photos required`);
  const kinds = buffers.map((b) => {
    if (!b?.length || b.length > MAX_IMAGE_BYTES) throw new BadRequestException('A photo is empty or too large');
    const kind = sniffImage(b);
    if (!kind) throw new BadRequestException('Only PNG, JPEG or WebP photos are accepted');
    return kind;
  });
  await mkdir(uploadDirFor('listings'), { recursive: true });
  const names = kinds.map((k) => `${randomUUID()}.${k.ext}`);
  try {
    await Promise.all(names.map((name, i) => writeFile(join(uploadDirFor('listings'), name), buffers[i])));
  } catch (e) {
    await removeListingImages(names.map((n) => `${LISTING_IMAGE_PREFIX}${n}`));
    throw e;
  }
  return names.map((n) => `${LISTING_IMAGE_PREFIX}${n}`);
}

/** Deletes files this feature wrote (used when saving the listing fails after the photos were stored). */
export async function removeListingImages(urls: string[]) {
  for (const url of urls) {
    if (!url.startsWith(LISTING_IMAGE_PREFIX)) continue;
    await unlink(join(uploadDirFor('listings'), url.slice(LISTING_IMAGE_PREFIX.length))).catch(() => undefined);
  }
}
