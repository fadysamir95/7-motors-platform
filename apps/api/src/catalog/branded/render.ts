import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { dirname, join, resolve } from 'path';
import sharp, { type CreateText, type OverlayOptions } from 'sharp';
import { BRAND, BrandedConfig, DEFAULT_FEATURES, FEATURE_ICON, FEATURE_LABEL, FEATURE_SLOTS, NAME_AREA, PRODUCT_AREA, TEMPLATE_FILE, TEMPLATE_SIZE } from './config';
import { cutout, visibleBox } from './cutout';
import { iconSvg } from './icons';

/** Finds a file or folder by walking up from this file (works from `src` under ts-node and from `dist`). */
export function findUp(relative: string): string | null {
  let dir = __dirname;
  for (let i = 0; i < 10; i++) {
    const candidate = join(dir, relative);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export const templatePath = () => {
  const fromEnv = process.env.BRAND_TEMPLATE_PATH?.trim();
  const found = fromEnv && existsSync(resolve(fromEnv)) ? resolve(fromEnv) : findUp(join('apps', 'web', 'public', 'images', TEMPLATE_FILE)) ?? findUp(join('web', 'public', 'images', TEMPLATE_FILE));
  if (!found) throw new Error(`The 7 MOTORS template was not found (set BRAND_TEMPLATE_PATH): ${TEMPLATE_FILE}`);
  return found;
};
const fontPath = (name: string) => {
  const found = findUp(join('assets', 'fonts', name)) ?? findUp(join('apps', 'api', 'assets', 'fonts', name));
  if (!found) throw new Error(`Font file missing: ${name}`);
  return found;
};

let templateCache: Buffer | null = null;

type Box = { left: number; top: number; right: number; bottom: number };

/**
 * A patch of the template's own background for the box: the area (plus a margin) is median-filtered, which removes the
 * thin printed strokes and keeps the dark gradient under them, and the result is drawn back over the sample text with
 * feathered edges (opaque inside the box, fading out over `FEATHER` pixels around it). Nothing is invented.
 */
const FEATHER = 10;
/** The template never changes, so each patch is computed once per process. */
const patchCache = new Map<string, Promise<OverlayOptions>>();
function coverPatch(template: Buffer, box: Box): Promise<OverlayOptions> {
  const key = `${box.left},${box.top},${box.right},${box.bottom}`;
  let hit = patchCache.get(key);
  if (!hit) {
    hit = makePatch(template, box);
    hit.catch(() => patchCache.delete(key));
    patchCache.set(key, hit);
  }
  return hit;
}

async function makePatch(template: Buffer, box: Box): Promise<OverlayOptions> {
  const clamp = (v: number) => Math.max(0, Math.min(TEMPLATE_SIZE, v));
  const rx0 = clamp(box.left - FEATHER), ry0 = clamp(box.top - FEATHER), rx1 = clamp(box.right + FEATHER), ry1 = clamp(box.bottom + FEATHER);
  const w = rx1 - rx0, h = ry1 - ry0;
  const mx0 = clamp(rx0 - 24), my0 = clamp(ry0 - 24), mx1 = clamp(rx1 + 24), my1 = clamp(ry1 + 24);
  // Median at a third of the size (nearest-neighbour down, smooth up): the window then covers ~75 px, enough to erase thick headline letters.
  const SCALE = 3;
  const sw = Math.ceil((mx1 - mx0) / SCALE), sh = Math.ceil((my1 - my0) / SCALE);
  const small = await sharp(template).extract({ left: mx0, top: my0, width: mx1 - mx0, height: my1 - my0 }).removeAlpha().resize(sw, sh, { kernel: 'nearest', fit: 'fill' }).median(25).toBuffer();
  const rgb = await sharp(small).resize(mx1 - mx0, my1 - my0, { kernel: 'cubic', fit: 'fill' }).extract({ left: rx0 - mx0, top: ry0 - my0, width: w, height: h }).raw().toBuffer();
  const core = { left: box.left - rx0, top: box.top - ry0, width: box.right - box.left, height: box.bottom - box.top };
  const alpha = await sharp({ create: { width: w, height: h, channels: 3, background: '#000' } })
    .composite([{ input: { create: { width: core.width, height: core.height, channels: 3, background: '#fff' } }, left: core.left, top: core.top }])
    .blur(FEATHER / 2.5)
    .extractChannel(0)
    .raw()
    .toBuffer();
  const png = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).joinChannel(alpha, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
  return { input: png, left: rx0, top: ry0 };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One line of text as a transparent image. The size shrinks until it fits `maxWidth`; returns null when empty. */
async function textLine(text: string, opts: { font: 'Tajawal ExtraBold' | 'Tajawal Bold'; fontFile: string; color: string; maxSize: number; minSize: number; maxWidth: number; rtl: boolean; italic?: boolean }) {
  for (let size = opts.maxSize; size >= opts.minSize; size -= 2) {
    const buf = await sharp({ text: { text: `<span foreground="${opts.color}">${esc(text)}</span>`, font: `${opts.font} ${size}px`, fontfile: opts.fontFile, rgba: true, dpi: 72, rtl: opts.rtl } as CreateText }).png().toBuffer();
    const m = await sharp(buf).metadata();
    if ((m.width ?? 0) <= opts.maxWidth || size - 2 < opts.minSize) {
      let out = buf;
      if (opts.italic) {
        // The template's English name is slanted; the font has no italic, so the glyphs are sheared (not redrawn).
        const pad = 12;
        out = await sharp(buf).extend({ left: pad, right: pad + 14, top: 4, bottom: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }).affine([[1, -0.2], [0, 1]], { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      }
      const mm = await sharp(out).metadata();
      return { input: out, width: mm.width ?? 0, height: mm.height ?? 0 };
    }
  }
  return null;
}

export type RenderResult = { image: Buffer; warnings: string[] };

/** Draws the part, the names and the features on the template and returns a JPEG of exactly the template's size. */
export async function renderBrandedImage(config: BrandedConfig, original: Buffer): Promise<RenderResult> {
  const warnings: string[] = [];
  const template = (templateCache ??= await readFile(templatePath()));
  const tmeta = await sharp(template).metadata();
  if (tmeta.width !== TEMPLATE_SIZE || tmeta.height !== TEMPLATE_SIZE) throw new Error('The 7 MOTORS template has unexpected dimensions');
  const layers: OverlayOptions[] = [];
  const extra = fontPath('Tajawal-ExtraBold.ttf');
  const bold = fontPath('Tajawal-Bold.ttf');

  // 1) cover the sample texts and sample features (patches taken from the template's own corners)
  layers.push(await coverPatch(template, NAME_AREA.cover));
  const features = (config.features.length ? config.features : DEFAULT_FEATURES).slice(0, 4);
  for (let i = 0; i < FEATURE_SLOTS.length; i++) layers.push(await coverPatch(template, FEATURE_SLOTS[i].cover));

  // 2) the part, contained in the placeholder, scaled and moved by the admin's settings
  const cut = await cutout(original, config.removeBackground);
  if (config.removeBackground && !cut.backgroundRemoved) warnings.push('BACKGROUND_NOT_REMOVED');
  const box = await visibleBox(cut.png);
  if (!box) throw new Error('The photo has no visible content');
  const part = await sharp(cut.png).extract(box).png().toBuffer();
  const fit = Math.min(PRODUCT_AREA.width / box.width, PRODUCT_AREA.height / box.height) * config.scale;
  let pw = Math.max(8, Math.round(box.width * fit));
  let ph = Math.max(8, Math.round(box.height * fit));
  const resized = await sharp(part).resize(pw, ph, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
  const cx = PRODUCT_AREA.left + PRODUCT_AREA.width / 2 + config.offsetX;
  const cy = PRODUCT_AREA.top + PRODUCT_AREA.height / 2 + config.offsetY;
  let left = Math.round(cx - pw / 2);
  let top = Math.round(cy - ph / 2);
  // a soft floor shadow under the part (drawn, not part of the photo)
  const shW = Math.round(pw * 0.8);
  const shH = Math.max(14, Math.round(ph * 0.1));
  const shadow = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${shW}" height="${shH}"><ellipse cx="${shW / 2}" cy="${shH / 2}" rx="${shW / 2 - 4}" ry="${shH / 2 - 3}" fill="#000" fill-opacity="0.55"/></svg>`)).blur(Math.max(4, shH / 4)).png().toBuffer();
  const place = async (input: Buffer, w: number, h: number, l: number, t: number): Promise<OverlayOptions | null> => {
    // sharp needs the overlay inside the canvas: crop whatever sticks out
    const x0 = Math.max(0, l), y0 = Math.max(0, t);
    const x1 = Math.min(TEMPLATE_SIZE, l + w), y1 = Math.min(TEMPLATE_SIZE, t + h);
    if (x1 <= x0 || y1 <= y0) return null;
    const img = x0 === l && y0 === t && x1 === l + w && y1 === t + h ? input : await sharp(input).extract({ left: x0 - l, top: y0 - t, width: x1 - x0, height: y1 - y0 }).png().toBuffer();
    return { input: img, left: x0, top: y0 };
  };
  const sh = await place(shadow, shW, shH, Math.round(cx - shW / 2), top + ph - Math.round(shH * 0.6));
  if (sh) layers.push(sh);
  const partLayer = await place(resized, pw, ph, left, top);
  if (partLayer) layers.push(partLayer);
  if (!partLayer) warnings.push('PART_OUTSIDE_CANVAS');

  // 3) names
  const ar = config.nameAr.trim();
  const en = config.nameEn?.trim() ?? '';
  const arLine = await textLine(ar, { font: 'Tajawal ExtraBold', fontFile: extra, color: BRAND.white, maxSize: 66, minSize: 30, maxWidth: NAME_AREA.maxWidth, rtl: true });
  if (arLine) {
    const l = await place(arLine.input, arLine.width, arLine.height, NAME_AREA.right - arLine.width, Math.round((en ? NAME_AREA.arCenterY : NAME_AREA.soloArCenterY) - arLine.height / 2));
    if (l) layers.push(l);
  }
  if (en) {
    const enLine = await textLine(en, { font: 'Tajawal ExtraBold', fontFile: extra, color: BRAND.lime, maxSize: 58, minSize: 26, maxWidth: NAME_AREA.maxWidth, rtl: false, italic: true });
    if (enLine) {
      const l = await place(enLine.input, enLine.width, enLine.height, NAME_AREA.right - enLine.width + 14, Math.round(NAME_AREA.enCenterY - enLine.height / 2));
      if (l) layers.push(l);
    }
  }

  // 4) features, first one at the right
  for (let i = 0; i < features.length; i++) {
    const slot = FEATURE_SLOTS[i];
    const icon = await sharp(iconSvg(features[i].icon, FEATURE_ICON.size)).png().toBuffer();
    layers.push({ input: icon, left: Math.round(slot.cx - FEATURE_ICON.size / 2), top: FEATURE_ICON.top });
    const label = await sharp({ text: { text: `<span foreground="${BRAND.white}">${esc(features[i].label)}</span>`, font: `Tajawal Bold ${FEATURE_LABEL.size}px`, fontfile: bold, rgba: true, dpi: 72, rtl: true, width: FEATURE_LABEL.width, align: 'centre' } as CreateText }).png().toBuffer();
    const lm = await sharp(label).metadata();
    const l = await place(label, lm.width ?? 0, lm.height ?? 0, Math.round(slot.cx - (lm.width ?? 0) / 2), FEATURE_LABEL.top);
    if (l) layers.push(l);
  }

  const image = await sharp(template).removeAlpha().composite(layers).jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
  return { image, warnings };
}
