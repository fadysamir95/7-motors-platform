import type { Metadata } from 'next';

// The chosen cars live in the visitor's own browser: nothing here for a search engine.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function CompareCarsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
