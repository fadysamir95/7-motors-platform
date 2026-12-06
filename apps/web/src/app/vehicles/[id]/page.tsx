import { connection } from 'next/server';
import { Suspense } from 'react';
import VehiclePartsClient from './VehiclePartsClient';

/**
 * The title and link preview of this page come from the catalog at request time (see layout.tsx). This marker, which
 * renders nothing, tells Next.js that is intended, so the page itself can still be prerendered. It sits in a Suspense
 * so it never blocks the shell. Do not move `await connection()` out of it.
 */
async function DynamicMarker() {
  await connection();
  return null;
}

export default function VehiclePage() {
  return (
    <>
      <Suspense fallback={null}>
        <DynamicMarker />
      </Suspense>
      {/* useSearchParams (the filters in the address) needs a Suspense boundary */}
      <Suspense fallback={null}>
        <VehiclePartsClient />
      </Suspense>
    </>
  );
}
