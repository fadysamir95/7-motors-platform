import type { Metadata } from 'next';

// Search results are not pages worth indexing.
export const metadata: Metadata = { title: 'بحث | Search', robots: { index: false, follow: true } };

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
