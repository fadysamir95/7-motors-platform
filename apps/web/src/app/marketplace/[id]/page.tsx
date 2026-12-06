import { connection } from 'next/server';
import { Suspense } from 'react';
import MarketplaceDetailPage from './ListingClient';

/**
 * The title and link preview of this page come from the marketplace at request time (see layout.tsx). This marker,
 * which renders nothing, tells Next.js that is intended, so the page itself can still be prerendered. It sits in a
 * Suspense so it never blocks the shell. Do not move `await connection()` out of it.
 */
async function DynamicMarker() {
  await connection();
  return null;
}

export default function ListingPage() {
  return (
    <>
      <Suspense fallback={null}>
        <DynamicMarker />
      </Suspense>
      <MarketplaceDetailPage />
    </>
  );
}
