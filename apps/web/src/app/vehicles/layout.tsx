import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { LOCALE_COOKIE } from '@/lib/locale-cookie';
import { SITE_URL } from '@/lib/site-url';

const BRAND = 'SEVEN MOTORS';

/** The browse page: title and description in the visitor's language. A vehicle page replaces them with its own. */
export async function generateMetadata(): Promise<Metadata> {
  const ar = (await cookies()).get(LOCALE_COOKIE)?.value !== 'en';
  const title = ar ? `قطع غيار رينو حسب السيارة | ${BRAND}` : `Renault spare parts by vehicle | ${BRAND}`;
  const description = ar
    ? 'اختر موديل رينو والإصدار والمحرك وسنة الصنع لتعرف قطع الغيار المناسبة لسيارتك.'
    : 'Choose your Renault model, version, engine and year to find the spare parts that fit your car.';
  return { title, description, alternates: { canonical: `${SITE_URL}/vehicles` }, openGraph: { type: 'website', siteName: BRAND, title, description, url: `${SITE_URL}/vehicles` } };
}

/** The title depends on the language cookie at request time; this marker (renders nothing) says that is intended. */
async function DynamicMarker() {
  await connection();
  return null;
}

export default function VehiclesLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <DynamicMarker />
      </Suspense>
      {children}
    </>
  );
}
