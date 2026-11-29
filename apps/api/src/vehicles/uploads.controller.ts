import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { IMAGE_FILE_RE, IMAGE_MIME, UploadKind, uploadDirFor } from './vehicle-images';

/** Serves the uploaded photos (vehicle models and spare parts by staff, car listings by sellers). Public on purpose: they are shown on the storefront. */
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
    res.sendFile(file, { root: uploadDirFor(kind), dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ statusCode: 404, message: 'Not Found' });
    });
  }
}
