import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { Suspense } from 'react';
import CompareCarsBar from '@/components/CompareCarsBar';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { SITE_URL } from '@/lib/site-url';

const BRAND = 'SEVEN MOTORS';

/**
 * The browse page: title, description and canonical address in the visitor's language. A listing page and the
 * sell-your-car page replace them with their own.
 */
export async function generateMetadata(): Promise<Metadata> {
  const ar = (await cookies()).get(LOCALE_COOKIE)?.value !== 'en';
  const title = ar ? `سيارات رينو للبيع | ${BRAND}` : `Renault cars for sale | ${BRAND}`;
  const description = ar
    ? 'سيارات رينو مستعملة يعرضها أصحابها، كل إعلان بصوره ومواصفاته وسعره وتقرير الفحص إن وُجد.'
    : 'Used Renault cars listed by their owners, each with photos, specifications, price and an inspection report when available.';
  return {
    title,
    description,
    alternates: { canonical: `${SITE_URL}/marketplace` },
    openGraph: { type: 'website', siteName: BRAND, title, description, url: `${SITE_URL}/marketplace` },
  };
}

/** The title depends on the language cookie at request time; this marker (renders nothing) says that is intended. */
async function DynamicMarker() {
  await connection();
  return null;
}

/** The marketplace pages share the small "compare cars" pill that shows while cars are chosen. */
export default function MarketplaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <DynamicMarker />
      </Suspense>
      {children}
      <CompareCarsBar />
    </>
  );
}
