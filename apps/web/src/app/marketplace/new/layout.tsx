import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { SITE_URL } from '@/lib/site-url';

const BRAND = 'SEVEN MOTORS';

/** The sell-your-car form: its own title and canonical address, so it does not inherit the browse page's. */
export async function generateMetadata(): Promise<Metadata> {
  const ar = (await cookies()).get(LOCALE_COOKIE)?.value !== 'en';
  const title = ar ? `بيع سيارتك | ${BRAND}` : `Sell your car | ${BRAND}`;
  const description = ar ? 'أضف إعلان سيارتك بصورها ومواصفاتها وسعرها، ويراجعه فريقنا قبل النشر.' : 'List your car with photos, specifications and price. Our team reviews every listing before it is published.';
  return { title, description, alternates: { canonical: `${SITE_URL}/marketplace/new` }, openGraph: { type: 'website', siteName: BRAND, title, description, url: `${SITE_URL}/marketplace/new` } };
}

/** The title depends on the language cookie at request time; this marker (renders nothing) says that is intended. */
async function DynamicMarker() {
  await connection();
  return null;
}

export default function NewListingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <DynamicMarker />
      </Suspense>
      {children}
    </>
  );
}
