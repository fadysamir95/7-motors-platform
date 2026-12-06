import sharp from 'sharp';
import { applyBrandFrame, hasBrandFrame } from '../src/marketplace/brand-frame';

/** Car photos get only the corner of the 7 MOTORS template (logo and green line): nothing else on the photo changes. */
describe('Marketplace: 7 MOTORS frame on car photos', () => {
  const photo = (w: number, h: number, format: 'jpeg' | 'png' | 'webp' = 'jpeg') =>
    sharp({ create: { width: w, height: h, channels: 3, background: '#4f7fb0' } })
      .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="${w * 0.3}" y="${h * 0.5}" width="${w * 0.4}" height="${h * 0.25}" fill="#b02020"/></svg>`) }])
      [format]()
      .toBuffer();
  const raw = (b: Buffer, box: { left: number; top: number; width: number; height: number }) => sharp(b).extract(box).removeAlpha().raw().toBuffer();
  const meanDiff = (a: Buffer, b: Buffer) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

  it('returns a JPEG of the same size and draws the frame in the top-left corner only', async () => {
    const src = await photo(1200, 800);
    const out = await applyBrandFrame(src);
    const meta = await sharp(out).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 800]);
    const corner = { left: 0, top: 0, width: 500, height: 130 };
    expect(meanDiff(await raw(src, corner), await raw(out, corner))).toBeGreaterThan(10);
    // the rest of the photo (right half, bottom half) is the photo itself (JPEG re-encoding only)
    for (const box of [{ left: 700, top: 0, width: 500, height: 800 }, { left: 0, top: 300, width: 1200, height: 500 }]) {
      expect(meanDiff(await raw(src, box), await raw(out, box))).toBeLessThan(3);
    }
  });

  it('leaves the car as it is: no background removal, nothing drawn in the middle', async () => {
    const src = await photo(1200, 800);
    const out = await applyBrandFrame(src);
    const middle = { left: 350, top: 380, width: 500, height: 200 };
    expect(meanDiff(await raw(src, middle), await raw(out, middle))).toBeLessThan(3);
  });

  it('keeps the top-left corner of the frame solid black, with no light wedge, even on a white photo', async () => {
    const white = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
    const out = await applyBrandFrame(white);
    const px = await sharp(out).extract({ left: 0, top: 0, width: 12, height: 12 }).removeAlpha().raw().toBuffer();
    expect(Math.max(...px)).toBeLessThan(40);
  });

  it.each(['png', 'webp'] as const)('accepts a %s and stores it as a JPEG', async (format) => {
    const out = await applyBrandFrame(await photo(900, 600, format));
    expect((await sharp(out).metadata()).format).toBe('jpeg');
  });

  it('shrinks a big photo to 1600 px on the long side and keeps portrait photos portrait', async () => {
    const out = await applyBrandFrame(await photo(2400, 3200));
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 1600]);
  });

  it('scales the frame with the photo width (same share of the width on a small photo)', async () => {
    const small = await applyBrandFrame(await photo(600, 400));
    const corner = { left: 0, top: 0, width: 250, height: 70 };
    const plain = await photo(600, 400);
    expect(meanDiff(await raw(plain, corner), await raw(small, corner))).toBeGreaterThan(10);
  });

  it('tells a framed photo from a plain one, so the backfill script runs once per photo', async () => {
    const plain = await photo(1200, 800);
    expect(await hasBrandFrame(plain)).toBe(false);
    const framed = await applyBrandFrame(plain);
    expect(await hasBrandFrame(framed)).toBe(true);
    expect(await hasBrandFrame(await applyBrandFrame(framed))).toBe(true);
  });

  it('refuses bytes that are not a readable image', async () => {
    await expect(applyBrandFrame(Buffer.from('<?php echo 1;'))).rejects.toThrow();
  });
});
