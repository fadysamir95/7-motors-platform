import type { Metadata } from 'next';
import Hero from '@/components/home/Hero';
import { siteConfig } from '@/lib/site-config';
import { SITE_URL } from '@/lib/site-url';
import ServiceSelection from '@/components/home/ServiceSelection';
import WholesaleBanner from '@/components/home/WholesaleBanner';
import FeaturedCars from '@/components/home/FeaturedCars';
import WhyMotors from '@/components/home/WhyMotors';
import HowItWorks from '@/components/home/HowItWorks';
import HomeParts, { NewArrivals, OffersRow } from '@/components/home/HomeParts';

const BRAND = 'SEVEN MOTORS';
// The home page stays static (no language cookie is read here), so its title is Arabic, the store's main language.
const TITLE = `${BRAND} | قطع غيار رينو وحجز صيانة في مصر`;
const DESCRIPTION = 'تسوّق قطع غيار رينو حسب سيارتك، واحجز موعد صيانة، واطلب بالجملة، وتصفّح سيارات رينو للبيع.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: SITE_URL },
  openGraph: { type: 'website', siteName: BRAND, title: TITLE, description: DESCRIPTION, url: SITE_URL, locale: 'ar_EG' },
  twitter: { card: 'summary', title: TITLE, description: DESCRIPTION },
};

/** schema.org Organization and WebSite (with the site search). Contact points appear only when configured. */
function HomeJsonLd() {
  const phone = siteConfig.phone ?? siteConfig.whatsapp;
  const data = [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: BRAND,
      url: SITE_URL,
      logo: `${SITE_URL}/brand/logo-dark-bg.png`,
      ...(phone ? { contactPoint: [{ '@type': 'ContactPoint', telephone: phone, contactType: 'customer service', areaServed: 'EG', availableLanguage: ['ar', 'en'] }] } : {}),
      ...(siteConfig.email ? { email: siteConfig.email } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: BRAND,
      url: SITE_URL,
      inLanguage: 'ar',
      potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/search?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
    },
  ];
  // "<" is escaped so no text can ever close the script tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export default function Home() {
  return (
    <>
      <HomeJsonLd />
      <Hero />
      <ServiceSelection />
      <HomeParts />
      <WholesaleBanner />
      <OffersRow />
      <NewArrivals />
      <FeaturedCars />
      <WhyMotors />
      <HowItWorks />
    </>
  );
}
