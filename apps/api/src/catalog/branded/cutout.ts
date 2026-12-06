import sharp from 'sharp';

export type Cutout = { png: Buffer; width: number; height: number; backgroundRemoved: boolean };

const MAX_SIDE = 1600;
const CORNER = 6;

/**
 * Prepares the part photo for the template: autorotates, limits the size, and makes a plain light background
 * transparent. Only the background connected to the photo's border is removed (a white part in the middle stays), and
 * only when the four corners agree on one light colour; a photo that already has transparency is used as it is. Any
 * other photo is returned untouched with `backgroundRemoved: false` so the admin can be told and choose another photo.
 * The part itself is never redrawn: only the alpha channel is computed.
 */
export async function cutout(input: Buffer, removeBackground: boolean): Promise<Cutout> {
  const base = sharp(input, { failOn: 'error' }).rotate().resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true }).ensureAlpha();
  const { data, info } = await base.raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const untouched = async (): Promise<Cutout> => ({ png: await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer(), width: w, height: h, backgroundRemoved: false });

  let transparent = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) transparent++;
  if (transparent > w * h * 0.01) return { ...(await untouched()), backgroundRemoved: true };
  if (!removeBackground) return untouched();

  // Average colour of each corner patch; they must agree and be light.
  const corners = [[0, 0], [w - CORNER, 0], [0, h - CORNER], [w - CORNER, h - CORNER]].map(([cx, cy]) => {
    const sum = [0, 0, 0];
    for (let y = cy; y < cy + CORNER; y++) for (let x = cx; x < cx + CORNER; x++) for (let c = 0; c < 3; c++) sum[c] += data[(y * w + x) * 4 + c];
    return sum.map((s) => s / (CORNER * CORNER));
  });
  const bg = [0, 1, 2].map((c) => corners.reduce((a, p) => a + p[c], 0) / 4);
  const agree = corners.every((p) => [0, 1, 2].every((c) => Math.abs(p[c] - bg[c]) <= 24));
  if (!agree || Math.min(...bg) < 205) return untouched();

  const TOL = 34;
  const isBg = (i: number) => Math.max(Math.abs(data[i] - bg[0]), Math.abs(data[i + 1] - bg[1]), Math.abs(data[i + 2] - bg[2])) <= TOL;
  const seen = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  const push = (p: number) => {
    if (seen[p] || !isBg(p * 4)) return;
    seen[p] = 1;
    queue[tail++] = p;
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < w * (h - 1)) push(p + w);
  }
  if (tail < w * h * 0.02 || tail > w * h * 0.97) return untouched();

  // Soft edge: blur the hard mask a little and tighten it, so no light halo is left around the part.
  const mask = Buffer.alloc(w * h);
  for (let p = 0; p < w * h; p++) mask[p] = seen[p] ? 0 : 255;
  const blurred = await sharp(mask, { raw: { width: w, height: h, channels: 1 } }).blur(1.1).raw().toBuffer({ resolveWithObject: true });
  const soft = blurred.data;
  const stride = blurred.info.channels;
  const out = Buffer.from(data);
  for (let p = 0; p < w * h; p++) out[p * 4 + 3] = Math.max(0, Math.min(255, Math.round(((soft[p * stride] - 96) * 255) / 159)));
  return { png: await sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer(), width: w, height: h, backgroundRemoved: true };
}

/** The box around the visible pixels, so margins are measured from the part and not from the photo's empty border. */
export async function visibleBox(png: Buffer): Promise<{ left: number; top: number; width: number; height: number } | null> {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[y * w + x] > 24) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  return maxX < 0 ? null : { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
