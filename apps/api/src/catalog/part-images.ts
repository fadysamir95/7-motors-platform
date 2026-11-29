import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { IMAGE_FILE_RE, MAX_IMAGE_BYTES, sniffImage, uploadDirFor } from '../vehicles/vehicle-images';

/** Uploaded part photos are served under this path (see UploadsController) and stored in ProductImage.url like any other link. */
export const PART_IMAGE_PREFIX = '/uploads/parts/';

/** Stores one uploaded photo and returns its address. The type is decided from the bytes, never from the name or the declared type. */
export async function savePartImage(buffer: Buffer): Promise<string> {
  if (!buffer?.length || buffer.length > MAX_IMAGE_BYTES) throw new BadRequestException('The image is empty or too large');
  const kind = sniffImage(buffer);
  if (!kind) throw new BadRequestException('Only PNG, JPEG or WebP images are accepted');
  const name = `${randomUUID()}.${kind.ext}`;
  await mkdir(uploadDirFor('parts'), { recursive: true });
  await writeFile(join(uploadDirFor('parts'), name), buffer);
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
    await unlink(join(uploadDirFor('parts'), name)).catch(() => undefined);
  }
}
