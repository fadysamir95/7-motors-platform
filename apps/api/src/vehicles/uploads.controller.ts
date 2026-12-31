import { Controller, Get, NotFoundException, Param, Query, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { IMAGE_FILE_RE, IMAGE_MIME, UploadKind, uploadDirFor } from './vehicle-images';
import { readRemoteFile, remoteStorageEnabled } from '../storage/file-store';
import { REPORT_FILE_RE, REPORT_MIME } from '../marketplace/inspection-report';

/** Serves the uploaded photos (vehicle models and spare parts by staff, car listings by sellers). Public on purpose: they are shown on the storefront. */
// Not rate limited: the website's image resizer asks for photos without the visitor's address, so all visitors would share one limit.
@SkipThrottle()
@Controller('uploads')
export class UploadsController {
  @Get('vehicles/:file')
  vehicle(@Param('file') file: string, @Res() res: Response) {
    return this.send('vehicles', file, res);
  }

  @Get('parts/:file')
  part(@Param('file') file: string, @Res() res: Response) {
    return this.send('parts', file, res);
  }

  @Get('listings/:file')
  listing(@Param('file') file: string, @Res() res: Response) {
    return this.send('listings', file, res);
  }

  /** Seller-uploaded inspection reports. `?download=1` asks the browser to save the file instead of showing it. */
  @Get('reports/:file')
  async report(@Param('file') file: string, @Query('download') download: string | undefined, @Res() res: Response) {
    const match = REPORT_FILE_RE.exec(file);
    if (!match) throw new NotFoundException();
    res.set({
      'Content-Type': REPORT_MIME[match[1]],
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="inspection-report.${match[1]}"`,
      'X-Content-Type-Options': 'nosniff',
      // No `sandbox` here: it would stop the browser's PDF viewer. Nothing else may load from the file.
      'Content-Security-Policy': "default-src 'none'",
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    return this.deliver('reports', file, res);
  }

  /** Sends the file from the local disk, or from the remote store when one is configured. */
  private async deliver(kind: UploadKind, file: string, res: Response) {
    if (remoteStorageEnabled()) {
      const body = await readRemoteFile(kind, file);
      if (!body) return res.status(404).json({ statusCode: 404, message: 'Not Found' });
      return res.send(body);
    }
    res.sendFile(file, { root: uploadDirFor(kind), dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ statusCode: 404, message: 'Not Found' });
    });
  }

  private send(kind: UploadKind, file: string, res: Response) {
    const match = IMAGE_FILE_RE.exec(file);
    if (!match) throw new NotFoundException();
    res.set({
      'Content-Type': IMAGE_MIME[match[1]],
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      // The web app is on another origin; helmet's default would stop it from showing these photos.
      'Cross-Origin-Resource-Policy': 'cross-origin',
      // File names are random and never reused, so a cached copy can never go stale.
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    return this.deliver(kind, file, res);
  }
}
