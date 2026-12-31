import { cacheLife } from 'next/cache';
import type { PartProduct } from '@/components/PartDetails';

/** Where the server-side code (pages, sitemap) reaches the API. Set API_INTERNAL_URL when the API has a private address. */
const API = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

/** A read from the website's own server. The key (server only) keeps these reads out of the API's per-address rate limit. */
function apiFetch(path: string): Promise<Response> {
  const key = process.env.INTERNAL_API_KEY;
  return fetch(`${API}${path}`, { signal: AbortSignal.timeout(8000), headers: key ? { 'x-internal-key': key } : undefined });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PublicPart = PartProduct & {
  updatedAt?: string;
  category?: { translations?: { locale: string; name: string }[] } | null;
};

/** One part as a shopper sees it, or null when it does not exist or is not on sale (the API answers 404 for both). */
export async function fetchPart(id: string): Promise<PublicPart | null> {
  if (!UUID.test(id)) return null;
  const res = await apiFetch(`/products/${id}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The catalog answered ${res.status}`);
  return (await res.json()) as PublicPart;
}

/** Ids and last-change dates of every part on sale, for the sitemap. Stops at 5,000 parts and on the first failure. */
export async function listPartsForSitemap(): Promise<{ id: string; updatedAt?: string }[]> {
  const found: { id: string; updatedAt?: string }[] = [];
  try {
    for (let page = 1; page <= 50; page++) {
      const res = await apiFetch(`/products?limit=100&page=${page}`);
      if (!res.ok) break;
      const body = (await res.json()) as { items: { id: string; updatedAt?: string }[]; totalPages: number };
      found.push(...body.items.map((p) => ({ id: p.id, updatedAt: p.updatedAt })));
      if (page >= body.totalPages) break;
    }
  } catch {
    // A sitemap with the fixed pages only is better than none.
  }
  return found;
}

export type PublicVehicle = {
  id: string;
  slug: string;
  name: string;
  imageUrl?: string | null;
  yearFrom?: number | null;
  yearTo?: number | null;
  isActive: boolean;
  images?: { url: string }[];
  parent?: { id: string; name: string; slug: string } | null;
  variants?: { engineType?: { name: string } | null }[];
};

/** One vehicle model or version, or null when it does not exist. */
export async function fetchVehicle(id: string): Promise<PublicVehicle | null> {
  if (!UUID.test(id)) return null;
  const res = await apiFetch(`/vehicles/${id}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The catalog answered ${res.status}`);
  return (await res.json()) as PublicVehicle;
}

/** Every active vehicle model and version, for the sitemap. Empty on failure (the fixed pages still go out). */
export async function listVehiclesForSitemap(): Promise<{ id: string; updatedAt?: string }[]> {
  try {
    const res = await apiFetch(`/vehicles?active=true`);
    if (!res.ok) return [];
    const rows = (await res.json()) as { id: string; updatedAt?: string }[];
    return Array.isArray(rows) ? rows.map((v) => ({ id: v.id, updatedAt: v.updatedAt })) : [];
  } catch {
    return [];
  }
}

/**
 * The same as fetchVehicle, kept for a few minutes: page titles and link previews do not need to be second-fresh, and
 * Next.js requires data read in generateMetadata to be cached (or the whole page to be dynamic).
 */
export async function fetchVehicleCached(id: string): Promise<PublicVehicle | null> {
  'use cache';
  cacheLife('minutes');
  return fetchVehicle(id);
}

export type PublicListing = {
  id: string;
  year: number;
  price: string | number;
  mileage: number;
  transmission: string;
  fuelType: string;
  condition: string;
  color?: string | null;
  description?: string | null;
  status: string;
  publishedAt?: string | null;
  inspectionGovernorate?: string | null;
  trafficUnit?: string | null;
  trimLevel?: string | null;
  model: { id: string; name: string; slug: string };
  images: { id: string; url: string; sortOrder: number }[];
};

/** One car listing as a visitor sees it, or null when it is not public (the API answers 404 for every hidden state). */
export async function fetchListing(id: string): Promise<PublicListing | null> {
  if (!UUID.test(id)) return null;
  const res = await apiFetch(`/marketplace/listings/${id}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The marketplace answered ${res.status}`);
  return (await res.json()) as PublicListing;
}

/** Same as fetchListing, kept for a few minutes (Next.js needs data read in generateMetadata to be cached). */
export async function fetchListingCached(id: string): Promise<PublicListing | null> {
  'use cache';
  cacheLife('minutes');
  return fetchListing(id);
}

/** Ids of the published listings, for the sitemap. Stops at 2,000 listings and on the first failure. */
export async function listListingsForSitemap(): Promise<{ id: string; updatedAt?: string }[]> {
  const found: { id: string; updatedAt?: string }[] = [];
  try {
    for (let page = 1; page <= 40; page++) {
      const res = await apiFetch(`/marketplace/listings?limit=50&page=${page}`);
      if (!res.ok) break;
      const body = (await res.json()) as { items: { id: string; publishedAt?: string | null }[]; totalPages?: number };
      found.push(...body.items.map((l) => ({ id: l.id, updatedAt: l.publishedAt ?? undefined })));
      if (page >= (body.totalPages ?? 1)) break;
    }
  } catch {
    // Fixed pages still go out.
  }
  return found;
}
