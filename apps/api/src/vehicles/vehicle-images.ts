import { tmpdir } from 'os';
import { join } from 'path';

/** Largest accepted upload. Car photos are resized by the browser, so this is generous. */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/** Uploaded files are served back under this path (see UploadsController). */
export const IMAGE_URL_PREFIX = '/uploads/vehicles/';

/** Names we generate ourselves: a UUID plus one of the three allowed extensions. Anything else is never read from or served. */
export const IMAGE_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;

export const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

const uploadRoot = () => process.env.UPLOAD_DIR || (process.env.NODE_ENV === 'test' ? join(tmpdir(), 'motors-test-uploads') : join(process.cwd(), 'uploads'));

/** What staff can upload; each kind has its own folder and its own public address (/uploads/<kind>/<file>). */
export type UploadKind = 'vehicles' | 'parts' | 'listings' | 'reports';
export const uploadDirFor = (kind: UploadKind) => join(uploadRoot(), kind);
export const uploadDir = () => uploadDirFor('vehicles');

/** Identifies the image from its first bytes. The file name and the declared type sent by the client are never trusted. */
export function sniffImage(buf: Buffer): { ext: 'png' | 'jpg' | 'webp' } | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp' };
  return null;
}
