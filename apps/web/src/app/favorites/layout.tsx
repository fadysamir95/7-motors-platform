import type { Metadata } from 'next';

// The list lives in the visitor's own browser: nothing here for a search engine.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function FavoritesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
