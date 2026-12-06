import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Suspense } from 'react';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { fetchVehicleCached, type PublicVehicle } from '@/lib/server-api';
import { SITE_URL, vehicleUrl } from '@/lib/site-url';

type Props = { params: Promise<{ id: string }>; children: React.ReactNode };

const BRAND = 'SEVEN MOTORS';

async function visitorLocale(): Promise<'ar' | 'en'> {
  return (await cookies()).get(LOCALE_COOKIE)?.value === 'en' ? 'en' : 'ar';
}

const shortName = (name: string) => name.replace(/^Renault\s+/i, '').trim();

/** What a vehicle page says about itself in search results and link previews, from facts the catalog already holds. */
function describe(v: PublicVehicle, locale: 'ar' | 'en') {
  const name = shortName(v.name);
  // Production years, unless the version's own name already carries them ("Duster 2014-2018").
  const years = v.yearFrom && !/\d{4}/.test(name) ? `${v.yearFrom}–${v.yearTo ?? (locale === 'ar' ? 'الآن' : 'present')}` : '';
  const engines = [...new Set((v.variants ?? []).map((x) => x.engineType?.name).filter((n): n is string => Boolean(n)))];
  const label = [name, years].filter(Boolean).join(' ');
  const title = locale === 'ar' ? `قطع غيار رينو ${label}` : `Renault ${label} spare parts`;
  const description =
    locale === 'ar'
      ? `قطع غيار رينو ${label}${engines.length ? ` (المحركات: ${engines.join('، ')})` : ''}. اختر المحرك وسنة الصنع لتعرف القطع المناسبة لسيارتك واطلبها أونلاين من ${BRAND}.`
      : `Spare parts for the Renault ${label}${engines.length ? ` (engines: ${engines.join(', ')})` : ''}. Pick the engine and year to see the parts that fit your car and order online from ${BRAND}.`;
  const photo = v.images?.[0]?.url ?? v.imageUrl ?? null;
  const image = photo ? (/^https?:\/\//i.test(photo) ? photo : `${SITE_URL}${photo.startsWith('/') ? '' : '/'}${photo}`) : null;
  return { name, title, description, image };
}

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  const { id } = await params;
  const vehicle = await fetchVehicleCached(id).catch(() => null);
  // A missing or hidden model must not be listed by search engines.
  if (!vehicle || !vehicle.isActive) return { title: BRAND, robots: { index: false } };
  const locale = await visitorLocale();
  const { title, description, image } = describe(vehicle, locale);
  const full = `${title} | ${BRAND}`;
  return {
    title: full,
    description,
    alternates: { canonical: vehicleUrl(id) },
    openGraph: { type: 'website', siteName: BRAND, title: full, description, url: vehicleUrl(id), locale: locale === 'ar' ? 'ar_EG' : 'en_US', ...(image ? { images: [{ url: image, alt: title }] } : {}) },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: full, description, ...(image ? { images: [image] } : {}) },
  };
}

/** schema.org BreadcrumbList: Home > Vehicles > (parent model) > this model, which search engines can show under the title. */
async function Breadcrumbs({ params }: Pick<Props, 'params'>) {
  const { id } = await params;
  const vehicle = await fetchVehicleCached(id).catch(() => null);
  if (!vehicle || !vehicle.isActive) return null;
  const locale = await visitorLocale();
  const trail = [
    { name: locale === 'ar' ? 'الرئيسية' : 'Home', url: SITE_URL },
    { name: locale === 'ar' ? 'قطع الغيار حسب السيارة' : 'Parts by vehicle', url: `${SITE_URL}/vehicles` },
    ...(vehicle.parent ? [{ name: shortName(vehicle.parent.name), url: vehicleUrl(vehicle.parent.id) }] : []),
    { name: shortName(vehicle.name), url: vehicleUrl(vehicle.id) },
  ];
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, item: t.url })),
  };
  // "<" is escaped so a model name can never close the script tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export default function VehicleLayout({ params, children }: Props) {
  return (
    <>
      <Suspense fallback={null}>
        <Breadcrumbs params={params} />
      </Suspense>
      {children}
    </>
  );
}
