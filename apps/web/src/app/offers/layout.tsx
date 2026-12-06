import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { SITE_URL } from '@/lib/site-url';

const BRAND = 'SEVEN MOTORS';

/** Title and description in the visitor's language (read from the language cookie at request time). */
export async function generateMetadata(): Promise<Metadata> {
  const ar = (await cookies()).get(LOCALE_COOKIE)?.value !== 'en';
  const title = ar ? `عروض قطع غيار رينو | ${BRAND}` : `Renault spare parts offers | ${BRAND}`;
  const description = ar ? 'قطع غيار رينو بأسعار مخفّضة، مرتبة من الأعلى خصمًا.' : 'Renault spare parts at reduced prices, biggest discounts first.';
  return { title, description, alternates: { canonical: `${SITE_URL}/offers` }, openGraph: { type: 'website', siteName: BRAND, title, description, url: `${SITE_URL}/offers` } };
}

/** The title depends on the language cookie at request time; this marker (renders nothing) says that is intended. */
async function DynamicMarker() {
  await connection();
  return null;
}

export default function OffersLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <DynamicMarker />
      </Suspense>
      {children}
    </>
  );
}
