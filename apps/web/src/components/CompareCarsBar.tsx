'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/components/LocaleProvider';
import { CAR_COMPARE_MAX, clearCarCompare, useCarCompare } from '@/lib/compare-cars';

/** A small pill at the bottom corner of the marketplace pages while cars are chosen: how many, a link to the table, and clear. */
export default function CompareCarsBar() {
  const { t } = useLocale();
  const ids = useCarCompare();
  const path = usePathname();
  // Only on the car list and a car's own page (not the listing form).
  if (ids.length === 0 || path.startsWith('/marketplace/new')) return null;
  return (
    <div className="fixed bottom-4 start-4 z-40 flex items-center gap-1 rounded-full bg-brand-ink py-1.5 ps-4 pe-1.5 text-brand-bone shadow-lg ring-1 ring-white/10" role="region" aria-label={t('ccTitle')}>
      <Link href="/compare-cars" className="whitespace-nowrap text-sm font-bold hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime">
        {t('ccBarLabel').replace('{n}', String(ids.length)).replace('{max}', String(CAR_COMPARE_MAX))}
      </Link>
      <button type="button" onClick={clearCarCompare} aria-label={t('cmpClear')} title={t('cmpClear')} className="grid h-8 w-8 place-items-center rounded-full text-brand-bone/80 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
}
