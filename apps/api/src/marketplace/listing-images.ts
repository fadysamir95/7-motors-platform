import { randomUUID } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { MAX_IMAGE_BYTES, sniffImage } from '../vehicles/vehicle-images';
import { applyBrandFrame } from './brand-frame';
import { deleteFile, putFile } from '../storage/file-store';

/** Car listing photos are served under this path (see UploadsController) and stored in CarListingImage.url. */
export const LISTING_IMAGE_PREFIX = '/uploads/listings/';

/** A listing needs at least this many photos and takes at most this many (the first is the main one). */
export const LISTING_PHOTO_MIN = 5;
export const LISTING_PHOTO_MAX = 10;

/**
 * Checks every photo first (type from the bytes, never from the name or the declared type), puts the 7 MOTORS frame
 * on each (a JPEG is stored, see brand-frame.ts) and only then writes them, so a bad fifth photo leaves nothing on
 * disk. Returns the addresses in the same order.
 */
export async function saveListingImages(buffers: Buffer[]): Promise<string[]> {
  if (buffers.length < LISTING_PHOTO_MIN || buffers.length > LISTING_PHOTO_MAX) {
    throw new BadRequestException(`Between ${LISTING_PHOTO_MIN} and ${LISTING_PHOTO_MAX} photos required`);
  }
  buffers.forEach((b) => {
    if (!b?.length || b.length > MAX_IMAGE_BYTES) throw new BadRequestException('A photo is empty or too large');
    const kind = sniffImage(b);
    if (!kind) throw new BadRequestException('Only PNG, JPEG or WebP photos are accepted');
  });
  const framed = await Promise.all(buffers.map((b) => applyBrandFrame(b)));
  const names = framed.map(() => `${randomUUID()}.jpg`);
  try {
    await Promise.all(names.map((name, i) => putFile('listings', name, framed[i], 'image/jpeg')));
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
    await deleteFile('listings', url.slice(LISTING_IMAGE_PREFIX.length));
  }
}
