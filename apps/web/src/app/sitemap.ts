import type { MetadataRoute } from 'next';
import { listListingsForSitemap, listPartsForSitemap, listVehiclesForSitemap } from '@/lib/server-api';
import { SITE_URL } from '@/lib/site-url';

/** The public pages, every active vehicle model and every part on sale. Private pages (cart, checkout, tracking, staff) are left out on purpose. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const fixed = ['', '/vehicles', '/offers', '/booking', '/marketplace', '/wholesale', '/maintenance-contracts'].map((path) => ({ url: `${SITE_URL}${path}`, lastModified: now }));
  const parts = (await listPartsForSitemap()).map((p) => ({ url: `${SITE_URL}/parts/${p.id}`, lastModified: p.updatedAt ? new Date(p.updatedAt) : now }));
  const vehicles = (await listVehiclesForSitemap()).map((v) => ({ url: `${SITE_URL}/vehicles/${v.id}`, lastModified: v.updatedAt ? new Date(v.updatedAt) : now }));
  const listings = (await listListingsForSitemap()).map((l) => ({ url: `${SITE_URL}/marketplace/${l.id}`, lastModified: l.updatedAt ? new Date(l.updatedAt) : now }));
  return [...fixed, ...vehicles, ...parts, ...listings];
}
