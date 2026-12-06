/**
 * One-off data fix: puts the 7 MOTORS frame (see src/marketplace/brand-frame.ts) on the photos of car listings that
 * were saved before the frame existed. For each photo a new framed JPEG is stored under a new name and the listing
 * image row points to it; the ORIGINAL FILE IS KEPT (nothing is deleted), so a change can be undone by pointing the row
 * back. A photo that already shows the frame is skipped, so running it twice does nothing the second time. Photos that
 * were stamped with the old browser logo keep that stamp and get the frame too.
 *
 * Dry run by default (prints what would change). Run from apps/api:
 *   npx ts-node prisma/frame-listing-photos.ts            (dry run)
 *   npx ts-node prisma/frame-listing-photos.ts --apply
 */
import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { applyBrandFrame, hasBrandFrame } from '../src/marketplace/brand-frame';
import { LISTING_IMAGE_PREFIX } from '../src/marketplace/listing-images';
import { putFile, readFileBuffer } from '../src/storage/file-store';

const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');

async function main() {
  const rows = await prisma.carListingImage.findMany({ where: { url: { startsWith: LISTING_IMAGE_PREFIX } }, select: { id: true, url: true, listingId: true } });
  let framed = 0, skipped = 0, missing = 0;
  for (const row of rows) {
    const name = row.url.slice(LISTING_IMAGE_PREFIX.length);
    const original = await readFileBuffer('listings', name);
    if (!original) { missing++; console.log(`missing file: ${row.url}`); continue; }
    if (await hasBrandFrame(original)) { skipped++; continue; }
    const out = await applyBrandFrame(original);
    framed++;
    if (!apply) continue;
    const next = `${randomUUID()}.jpg`;
    await putFile('listings', next, out, 'image/jpeg');
    await prisma.carListingImage.update({ where: { id: row.id }, data: { url: `${LISTING_IMAGE_PREFIX}${next}` } });
    console.log(`${row.url} -> ${LISTING_IMAGE_PREFIX}${next}`);
  }
  console.log(`${apply ? 'Framed' : 'Would frame'} ${framed} photo(s); ${skipped} already framed; ${missing} file(s) missing; ${rows.length} checked.`);
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());
