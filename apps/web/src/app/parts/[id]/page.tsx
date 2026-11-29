import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { fetchPart, type PublicPart } from '@/lib/server-api';
import { SITE_URL, partUrl } from '@/lib/site-url';
import { unitPrice } from '@/lib/pricing';
import { partName } from '@/lib/part-name';
import PartPageClient from './PartPageClient';

type Props = { params: Promise<{ id: string }> };

const BRAND = 'SEVEN MOTORS';

async function visitorLocale(): Promise<'ar' | 'en'> {
  return (await cookies()).get(LOCALE_COOKIE)?.value === 'en' ? 'en' : 'ar';
}

/** What the page says about a part, in the visitor's language. Shared by the page metadata and the structured data. */
function describe(part: PublicPart, locale: 'ar' | 'en') {
  const tr = part.translations?.find((x) => x.locale === locale) ?? part.translations?.[0];
  const name = partName(part.translations, part.sku); // always the Arabic name
  const price = unitPrice(part); // the sale price when there is one
  const available = part.inventory ? part.inventory.stock - (part.inventory.reserved ?? 0) > 0 : false;
  const own = tr?.description?.trim().replace(/\s+/g, ' ');
  const facts = [part.brand, part.partCode ?? part.oemReference, `${price.toFixed(2)} ${locale === 'ar' ? 'ج.م' : 'EGP'}`, available ? (locale === 'ar' ? 'متوفر' : 'In stock') : locale === 'ar' ? 'غير متوفر حالياً' : 'Out of stock'].filter(Boolean);
  const description = own ? `${own.slice(0, 150)}${own.length > 150 ? '…' : ''}` : `${name} · ${facts.join(' · ')}`;
  const images = (part.images ?? []).map((i) => (/^https?:\/\//i.test(i.url) ? i.url : `${SITE_URL}${i.url.startsWith('/') ? '' : '/'}${i.url}`));
  return { name, price, available, description, images };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const part = await fetchPart(id).catch(() => null);
  if (!part) return { title: BRAND, robots: { index: false } };
  const locale = await visitorLocale();
  const { name, description, images } = describe(part, locale);
  const title = `${name} | ${BRAND}`;
  return {
    title,
    description,
    alternates: { canonical: partUrl(id) },
    openGraph: { type: 'website', siteName: BRAND, title, description, url: partUrl(id), locale: locale === 'ar' ? 'ar_EG' : 'en_US', ...(images[0] ? { images: [{ url: images[0], alt: name }] } : {}) },
    twitter: { card: images[0] ? 'summary_large_image' : 'summary', title, description, ...(images[0] ? { images: [images[0]] } : {}) },
  };
}

/** schema.org Product data, which lets Google show the price and availability. */
function structuredData(part: PublicPart, locale: 'ar' | 'en') {
  const { name, price, available, description, images } = describe(part, locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    description,
    sku: part.sku,
    ...(part.partCode ? { mpn: part.partCode } : {}),
    ...(part.brand ? { brand: { '@type': 'Brand', name: part.brand } } : {}),
    ...(images.length ? { image: images } : {}),
    offers: {
      '@type': 'Offer',
      url: partUrl(part.id),
      priceCurrency: 'EGP',
      price: price.toFixed(2),
      availability: available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
    },
  };
}

async function PartBody({ params }: Props) {
  const { id } = await params;
  const part = await fetchPart(id);
  if (!part) notFound();
  const locale = await visitorLocale();
  // "<" is escaped so a part name can never close the script tag.
  const json = JSON.stringify(structuredData(part, locale)).replace(/</g, '\\u003c');
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
      <PartPageClient part={part} />
    </>
  );
}

export default function PartPage({ params }: Props) {
  return (
    <Suspense fallback={<div className="container-xl py-10" aria-busy="true"><div className="h-96 animate-pulse rounded-3xl bg-slate-200" /></div>}>
      <PartBody params={params} />
    </Suspense>
  );
}
