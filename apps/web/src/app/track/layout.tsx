import type { Metadata } from 'next';

// An order lookup has nothing to offer a search engine.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function TrackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
