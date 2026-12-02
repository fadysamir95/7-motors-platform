import { randomUUID } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { BadRequestException } from '@nestjs/common';
import { sniffImage, uploadDirFor } from '../vehicles/vehicle-images';

/** Inspection reports are served under this path (see UploadsController) and stored in CarListing.inspectionReportUrl. */
export const REPORT_URL_PREFIX = '/uploads/reports/';

/** Largest accepted report (a scanned multi-page PDF fits). */
export const MAX_REPORT_BYTES = 5 * 1024 * 1024;

/** Names we generate ourselves: a UUID plus an allowed extension. Anything else is never read from or served. */
export const REPORT_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|png|jpg|webp)$/;

export const REPORT_MIME: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

/** A PDF, PNG, JPEG or WebP, decided from the first bytes (never from the file name or the declared type). */
export function sniffReport(buf: Buffer): { ext: 'pdf' | 'png' | 'jpg' | 'webp' } | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return { ext: 'pdf' };
  return sniffImage(buf);
}

/** A name that is safe to show: no path, no control characters, at most 120 characters. */
export function cleanReportName(original: string | undefined): string | null {
  const base = (original ?? '').split(/[\/]/).pop() ?? '';
  const name = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
  return name || null;
}

/** Checks the file first, then stores it under a generated name. Returns the public address. */
export async function saveInspectionReport(buffer: Buffer): Promise<string> {
  if (!buffer?.length || buffer.length > MAX_REPORT_BYTES) throw new BadRequestException('The inspection report is empty or larger than 5 MB');
  const kind = sniffReport(buffer);
  if (!kind) throw new BadRequestException('The inspection report must be a PDF, PNG, JPEG or WebP file');
  await mkdir(uploadDirFor('reports'), { recursive: true });
  const name = `${randomUUID()}.${kind.ext}`;
  await writeFile(join(uploadDirFor('reports'), name), buffer);
  return `${REPORT_URL_PREFIX}${name}`;
}

/** Deletes a report this feature wrote (used when saving the listing fails afterwards). */
export async function removeInspectionReport(url: string | null | undefined) {
  if (!url?.startsWith(REPORT_URL_PREFIX)) return;
  const name = url.slice(REPORT_URL_PREFIX.length);
  if (!REPORT_FILE_RE.test(name)) return;
  await unlink(join(uploadDirFor('reports'), name)).catch(() => undefined);
}
