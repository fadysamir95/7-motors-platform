// Copies the local uploaded photos (apps/api/uploads/<kind>/*) into a Supabase Storage bucket. It only READS the local
// files. Safe to run again: a file that is already there is overwritten with the same bytes.
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_KEY=... SUPABASE_BUCKET=uploads node scripts/upload-photos.mjs
import { readdir, readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';

const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_KEY?.trim();
const bucket = process.env.SUPABASE_BUCKET?.trim() || 'uploads';
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_KEY.');
  process.exit(1);
}

const root = process.env.UPLOAD_DIR || join(import.meta.dirname, '..', 'apps', 'api', 'uploads');
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };
let ok = 0;
let failed = 0;

for (const kind of ['vehicles', 'parts', 'listings', 'reports']) {
  let names = [];
  try {
    names = await readdir(join(root, kind));
  } catch {
    continue; // that folder does not exist locally
  }
  for (const name of names) {
    const type = TYPES[extname(name).toLowerCase()];
    if (!type) continue;
    const res = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${kind}/${encodeURIComponent(name)}`, {
      method: 'POST',
      // A new-style `sb_secret_...` key is not a JWT: it goes in `apikey` only. A legacy service_role key (a JWT) also goes in Authorization.
      headers: { ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), apikey: key, 'Content-Type': type, 'x-upsert': 'true' },
      body: await readFile(join(root, kind, name)),
    });
    if (res.ok) ok++;
    else {
      failed++;
      console.error(`FAILED ${kind}/${name}: ${res.status} ${(await res.text()).slice(0, 120)}`);
    }
  }
}
console.log(`Uploaded ${ok} file(s), ${failed} failed.`);
process.exit(failed ? 1 : 0);
