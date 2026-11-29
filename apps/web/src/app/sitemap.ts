import type { MetadataRoute } from 'next';
import { listPartsForSitemap } from '@/lib/server-api';
import { SITE_URL } from '@/lib/site-url';

/** The public pages and every part on sale. Private pages (cart, checkout, tracking, staff) are left out on purpose. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const fixed = ['', '/vehicles', '/booking', '/marketplace', '/wholesale'].map((path) => ({ url: `${SITE_URL}${path}`, lastModified: now }));
  const parts = (await listPartsForSitemap()).map((p) => ({ url: `${SITE_URL}/parts/${p.id}`, lastModified: p.updatedAt ? new Date(p.updatedAt) : now }));
  return [...fixed, ...parts];
}
