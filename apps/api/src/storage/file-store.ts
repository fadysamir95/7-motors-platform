import { mkdir, readFile, stat, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import { UploadKind, uploadDirFor } from '../vehicles/vehicle-images';

/**
 * Where uploaded files live. By default they are written to the local disk (`UPLOAD_DIR`), exactly as before.
 * When `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` are both set they go to a Supabase Storage bucket instead
 * (`SUPABASE_BUCKET`, default `uploads`), for hosts whose disk is wiped on every deploy. Public addresses do not
 * change: `/uploads/<kind>/<name>` is still served by `UploadsController`, which reads from whichever store is on.
 * The service key is a secret: it stays on the API and is never sent to the browser. The bucket can stay private.
 */
const remote = () => {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY?.trim();
  if (!url || !key) return null;
  return { url, key, bucket: process.env.SUPABASE_BUCKET?.trim() || 'uploads' };
};

export const remoteStorageEnabled = () => remote() !== null;

const objectUrl = (r: NonNullable<ReturnType<typeof remote>>, kind: UploadKind, name: string) =>
  `${r.url}/storage/v1/object/${encodeURIComponent(r.bucket)}/${kind}/${encodeURIComponent(name)}`;
// A new-style `sb_secret_...` key is not a JWT: it goes in `apikey` only. A legacy service_role key (a JWT) also goes in Authorization.
const auth = (r: NonNullable<ReturnType<typeof remote>>): Record<string, string> => ({
  ...(r.key.startsWith('eyJ') ? { Authorization: `Bearer ${r.key}` } : {}),
  apikey: r.key,
});

/** Stores a file under `kind/name`. Throws when the store refuses it, so callers never save an address with no file behind it. */
export async function putFile(kind: UploadKind, name: string, buffer: Buffer, contentType: string): Promise<void> {
  const r = remote();
  if (!r) {
    await mkdir(uploadDirFor(kind), { recursive: true });
    await writeFile(join(uploadDirFor(kind), name), buffer);
    return;
  }
  const res = await fetch(objectUrl(r, kind, name), {
    method: 'POST',
    headers: { ...auth(r), 'Content-Type': contentType, 'x-upsert': 'false' },
    body: new Uint8Array(buffer),
  });
  if (!res.ok) throw new Error(`File storage refused the upload (${res.status})`);
}

/** Deletes a file; a missing file or an unreachable store is not an error (cleanup must never break the request). */
export async function deleteFile(kind: UploadKind, name: string): Promise<void> {
  const r = remote();
  if (!r) {
    await unlink(join(uploadDirFor(kind), name)).catch(() => undefined);
    return;
  }
  await fetch(objectUrl(r, kind, name), { method: 'DELETE', headers: auth(r) }).catch(() => undefined);
}

/** True when `kind/name` exists in the store. */
export async function fileExists(kind: UploadKind, name: string): Promise<boolean> {
  const r = remote();
  if (!r) return stat(join(uploadDirFor(kind), name)).then((s) => s.isFile(), () => false);
  const res = await fetch(objectUrl(r, kind, name), { method: 'HEAD', headers: auth(r) }).catch(() => null);
  return !!res?.ok;
}

/** Reads a whole file from whichever store is on; null when it does not exist. */
export async function readFileBuffer(kind: UploadKind, name: string): Promise<Buffer | null> {
  if (remote()) return readRemoteFile(kind, name);
  return readFile(join(uploadDirFor(kind), name)).catch(() => null);
}

/** Reads a file from the remote store. Only used when `remoteStorageEnabled()`; returns null when it does not exist. */
export async function readRemoteFile(kind: UploadKind, name: string): Promise<Buffer | null> {
  const r = remote();
  if (!r) return null;
  const res = await fetch(objectUrl(r, kind, name), { headers: auth(r) });
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}
