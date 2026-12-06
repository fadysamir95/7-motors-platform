import CompareCarsBar from '@/components/CompareCarsBar';

/** The marketplace pages share the small "compare cars" pill that shows while cars are chosen. */
export default function MarketplaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <CompareCarsBar />
    </>
  );
}
