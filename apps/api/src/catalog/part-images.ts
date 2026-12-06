import { randomUUID } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { IMAGE_FILE_RE, IMAGE_MIME, MAX_IMAGE_BYTES, sniffImage } from '../vehicles/vehicle-images';
import { deleteFile, putFile, readFileBuffer } from '../storage/file-store';

/** Uploaded part photos are served under this path (see UploadsController) and stored in ProductImage.url like any other link. */
export const PART_IMAGE_PREFIX = '/uploads/parts/';

/** Stores one uploaded photo and returns its address. The type is decided from the bytes, never from the name or the declared type. */
export async function savePartImage(buffer: Buffer): Promise<string> {
  if (!buffer?.length || buffer.length > MAX_IMAGE_BYTES) throw new BadRequestException('The image is empty or too large');
  const kind = sniffImage(buffer);
  if (!kind) throw new BadRequestException('Only PNG, JPEG or WebP images are accepted');
  const name = `${randomUUID()}.${kind.ext}`;
  await putFile('parts', name, buffer, IMAGE_MIME[kind.ext]);
  return `${PART_IMAGE_PREFIX}${name}`;
}

/**
 * Deletes uploaded photos that no part uses any more. Only files this feature made are touched (the name must be one
 * of ours), and a photo some other part still shows is kept.
 */
export async function removeUnusedPartImages(prisma: PrismaService, urls: string[]) {
  for (const url of new Set(urls)) {
    if (!url.startsWith(PART_IMAGE_PREFIX)) continue;
    const name = url.slice(PART_IMAGE_PREFIX.length);
    if (!IMAGE_FILE_RE.test(name)) continue;
    if ((await prisma.productImage.count({ where: { url } })) > 0) continue;
    // The photo a branded image was made from stays while any part keeps it as its original.
    if ((await prisma.product.count({ where: { originalImageUrl: url } })) > 0) continue;
    await deleteFile('parts', name);
  }
}

/** Stores a generated JPEG (the 7 MOTORS branded image) with the same naming and serving as any part photo. */
export async function saveGeneratedPartImage(buffer: Buffer): Promise<string> {
  const name = `${randomUUID()}.jpg`;
  await putFile('parts', name, buffer, 'image/jpeg');
  return `${PART_IMAGE_PREFIX}${name}`;
}

/** Loads a part photo this site stored (by its /uploads/parts/ address); null when the file is gone. */
export async function loadPartPhoto(url: string): Promise<Buffer | null> {
  if (!url.startsWith(PART_IMAGE_PREFIX)) return null;
  const name = url.slice(PART_IMAGE_PREFIX.length);
  if (!IMAGE_FILE_RE.test(name)) return null;
  return readFileBuffer('parts', name);
}
