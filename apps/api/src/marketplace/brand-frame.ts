import { readFile } from 'fs/promises';
import { BadRequestException } from '@nestjs/common';
import sharp, { type Sharp } from 'sharp';
import { templatePath } from '../catalog/branded/render';

/**
 * The 7 MOTORS frame for car photos: the top-left corner of the brand template, on a solid black background. The area
 * the template's green line wraps (the logo header) is filled black and the logo and the green line are drawn on it;
 * everything else of the photo is untouched: no background removal, no name, no text. The shapes come from the
 * template itself (white and green pixels, and the region the green line encloses, found by a flood fill), so nothing
 * is redrawn or invented.
 */
const CORNER = { width: 820, height: 360 };
/** The frame is this fraction of the photo's width. */
const FRAME_SHARE = 0.46;
const MAX_SIDE = 1600;
/** Pixels (of the 820 px template crop) at the top-left that are always black. */
const ROUNDED_CORNER = 48;

let cornerCache: Promise<Buffer> | null = null;

/** Grows a 0/255 mask by about `radius` pixels. */
async function grow(mask: Buffer, w: number, h: number, radius: number): Promise<Buffer> {
  // sharp may hand back more than one channel after blur/threshold: keep only the first
  return sharp(mask, { raw: { width: w, height: h, channels: 1 } }).blur(radius).threshold(8).extractChannel(0).raw().toBuffer();
}

function corner(): Promise<Buffer> {
  cornerCache ??= (async () => {
    const { width: w, height: h } = CORNER;
    const rgb = await sharp(await readFile(templatePath())).extract({ left: 0, top: 0, width: w, height: h }).removeAlpha().raw().toBuffer();
    const isLine = (p: number) => rgb[p * 3 + 1] - rgb[p * 3 + 2] > 60 && rgb[p * 3] > 100;
    // The region the green line encloses with the top-left corner: a flood fill from the corner that the line stops.
    const inside = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0, tail = 0;
    const push = (p: number) => { if (!inside[p] && !isLine(p)) { inside[p] = 1; queue[tail++] = p; } };
    push(w * 2 + 2);
    while (head < tail) {
      const p = queue[head++];
      const x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < w * (h - 1)) push(p + w);
    }
    const flat = Buffer.alloc(w * h);
    for (let p = 0; p < w * h; p++) flat[p] = inside[p] ? 255 : 0;
    const black = await grow(flat, w, h, 3); // goes a little under the line, so no gap is left beside it
    const zone = await grow(flat, w, h, 9); // the line and the logo are only taken from here (not from the box below)
    const out = Buffer.alloc(w * h * 4);
    for (let p = 0; p < w * h; p++) {
      const r = rgb[p * 3], g = rgb[p * 3 + 1], b = rgb[p * 3 + 2];
      const lime = Math.min(1, Math.max(0, (g - b - 40) / 80));
      const white = Math.min(1, Math.max(0, (Math.min(r, g, b) - 120) / 70));
      // the template's own top-left corner is rounded, with a light pixel wedge outside it: keep that corner solid black
      const rounded = p % w < ROUNDED_CORNER && Math.floor(p / w) < ROUNDED_CORNER;
      const line = zone[p] && !rounded ? Math.max(lime, white) : 0;
      const back = rounded ? 1 : black[p] / 255;
      const alpha = line + back * (1 - line);
      out[p * 4] = alpha ? Math.round((r * line) / alpha) : 0;
      out[p * 4 + 1] = alpha ? Math.round((g * line) / alpha) : 0;
      out[p * 4 + 2] = alpha ? Math.round((b * line) / alpha) : 0;
      out[p * 4 + 3] = Math.round(alpha * 255);
    }
    return sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  })();
  cornerCache.catch(() => (cornerCache = null));
  return cornerCache;
}

/** Draws the frame on a car photo and returns a JPEG (at most 1600 px on the long side). */
export async function applyBrandFrame(input: Buffer): Promise<Buffer> {
  let base: Sharp;
  let width: number;
  try {
    const resized = await sharp(input, { failOn: 'error' }).rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true }).removeAlpha().toBuffer({ resolveWithObject: true });
    base = sharp(resized.data);
    width = resized.info.width;
  } catch {
    throw new BadRequestException('A photo could not be read');
  }
  const frameWidth = Math.max(1, Math.round(width * FRAME_SHARE));
  const frame = await sharp(await corner()).resize({ width: frameWidth }).png().toBuffer();
  return base.composite([{ input: frame, left: 0, top: 0 }]).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

/** True when the photo already shows the frame's green line in the frame's place (used by the backfill script to run only once per photo). */
export async function hasBrandFrame(photo: Buffer): Promise<boolean> {
  const resized = await sharp(photo).rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true }).removeAlpha().toBuffer({ resolveWithObject: true });
  const frameWidth = Math.max(1, Math.round(resized.info.width * FRAME_SHARE));
  const frame = await sharp(await corner()).resize({ width: frameWidth }).raw().toBuffer({ resolveWithObject: true });
  const fw = frame.info.width, fh = Math.min(frame.info.height, resized.info.height);
  const img = await sharp(resized.data).extract({ left: 0, top: 0, width: Math.min(fw, resized.info.width), height: fh }).raw().toBuffer({ resolveWithObject: true });
  let lime = 0, hit = 0;
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < Math.min(fw, img.info.width); x++) {
      const f = (y * fw + x) * 4;
      if (frame.data[f + 3] < 230 || frame.data[f + 1] - frame.data[f + 2] < 120) continue;
      lime++;
      const i = (y * img.info.width + x) * img.info.channels;
      if (img.data[i + 1] - img.data[i + 2] > 70 && img.data[i + 1] > 150) hit++;
    }
  }
  return lime > 50 && hit / lime > 0.5;
}
