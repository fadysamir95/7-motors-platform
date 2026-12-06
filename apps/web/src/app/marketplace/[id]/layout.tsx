import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { Suspense } from 'react';
import { CAR_COLORS } from '@/lib/car-colors';
import { formatNumber, formatPrice } from '@/lib/format';
import { governorateName } from '@/lib/governorates';
import { translations } from '@/lib/i18n';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { fetchListingCached, type PublicListing } from '@/lib/server-api';
import { SITE_URL, listingUrl } from '@/lib/site-url';

type Props = { params: Promise<{ id: string }>; children: React.ReactNode };

const BRAND = 'SEVEN MOTORS';

async function visitorLocale(): Promise<'ar' | 'en'> {
  return (await cookies()).get(LOCALE_COOKIE)?.value === 'en' ? 'en' : 'ar';
}

const absolute = (url: string) => (/^https?:\/\//i.test(url) ? url : `${SITE_URL}${url.startsWith('/') ? '' : '/'}${url}`);
const isPublic = (l: PublicListing | null): l is PublicListing => !!l && (l.status === 'PUBLISHED' || l.status === 'SOLD');

/** Title, description and photo of a listing, from public facts only (never the seller). */
function describe(l: PublicListing, locale: 'ar' | 'en') {
  const t = translations[locale];
  const model = l.model.name.replace(/^Renault\s+/i, '').trim();
  const sold = l.status === 'SOLD';
  const price = formatPrice(l.price, locale);
  const head = locale === 'ar' ? `رينو ${model} ${l.year}` : `Renault ${model} ${l.year}`;
  const title = `${sold ? (locale === 'ar' ? '(تم البيع) ' : '(Sold) ') : ''}${head}${price ? ` – ${price}` : ''}`;
  const colorKey = CAR_COLORS.find(([v]) => v === l.color)?.[1];
  const gearKey = l.transmission === 'Automatic' ? 'valAutomatic' : l.transmission === 'Manual' ? 'valManual' : null;
  const place = governorateName(l.inspectionGovernorate, locale);
  const facts = [
    `${formatNumber(l.mileage, locale)} ${t.km}`,
    gearKey ? t[gearKey] : null,
    colorKey ? t[colorKey] : null,
    place ? (locale === 'ar' ? `المعاينة في ${place}` : `viewing in ${place}`) : null,
  ].filter(Boolean);
  const description = `${head}: ${facts.join(locale === 'ar' ? '، ' : ', ')}. ${locale === 'ar' ? `سيارة مستعملة للبيع على ${BRAND}.` : `Used car for sale on ${BRAND}.`}`;
  const first = [...l.images].sort((a, b) => a.sortOrder - b.sortOrder)[0];
  return { title, description, head, image: first ? absolute(first.url) : null, sold };
}

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  const { id } = await params;
  const listing = await fetchListingCached(id).catch(() => null);
  // Missing, pending, rejected, expired or paused listings must not be listed by search engines.
  if (!isPublic(listing)) return { title: BRAND, robots: { index: false }, alternates: {} };
  const locale = await visitorLocale();
  const { title, description, image } = describe(listing, locale);
  const full = `${title} | ${BRAND}`;
  return {
    title: full,
    description,
    alternates: { canonical: listingUrl(id) },
    openGraph: { type: 'website', siteName: BRAND, title: full, description, url: listingUrl(id), locale: locale === 'ar' ? 'ar_EG' : 'en_US', ...(image ? { images: [{ url: image, alt: title }] } : {}) },
    twitter: { card: image ? 'summary_large_image' : 'summary', title: full, description, ...(image ? { images: [image] } : {}) },
  };
}

/** schema.org Car with an Offer, so search engines can show the price and whether it is still available. */
async function ListingJsonLd({ params }: Pick<Props, 'params'>) {
  const { id } = await params;
  const listing = await fetchListingCached(id).catch(() => null);
  if (!isPublic(listing)) return null;
  const locale = await visitorLocale();
  const { head, description, image, sold } = describe(listing, locale);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Car',
    name: head,
    description,
    url: listingUrl(id),
    brand: { '@type': 'Brand', name: 'Renault' },
    model: listing.model.name.replace(/^Renault\s+/i, '').trim(),
    vehicleModelDate: String(listing.year),
    mileageFromOdometer: { '@type': 'QuantitativeValue', value: listing.mileage, unitCode: 'KMT' },
    vehicleTransmission: listing.transmission,
    fuelType: listing.fuelType,
    ...(listing.color ? { color: listing.color } : {}),
    ...(image ? { image } : {}),
    offers: {
      '@type': 'Offer',
      price: Number(listing.price),
      priceCurrency: 'EGP',
      availability: sold ? 'https://schema.org/SoldOut' : 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/UsedCondition',
      url: listingUrl(id),
    },
  };
  // "<" is escaped so a description can never close the script tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export default function ListingLayout({ params, children }: Props) {
  return (
    <>
      <Suspense fallback={null}>
        <ListingJsonLd params={params} />
      </Suspense>
      {children}
    </>
  );
}
