'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale } from '@/components/LocaleProvider';
import { clearCompare, COMPARE_MAX, useCompare } from '@/lib/compare';

/** A small pill at the bottom corner while parts are chosen for comparison: how many, a link to the table, and clear. */
export default function CompareBar() {
  const { t } = useLocale();
  const ids = useCompare();
  const path = usePathname();
  if (ids.length === 0 || path.startsWith('/compare') || path.startsWith('/admin')) return null;
  return (
    <div className="fixed bottom-4 start-4 z-40 flex items-center gap-1 rounded-full bg-brand-ink py-1.5 ps-4 pe-1.5 text-brand-bone shadow-lg ring-1 ring-white/10" role="region" aria-label={t('cmpTitle')}>
      <Link href="/compare" className="whitespace-nowrap text-sm font-bold hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime">
        {t('cmpBarLabel').replace('{n}', String(ids.length)).replace('{max}', String(COMPARE_MAX))}
      </Link>
      <button type="button" onClick={clearCompare} aria-label={t('cmpClear')} title={t('cmpClear')} className="grid h-8 w-8 place-items-center rounded-full text-brand-bone/80 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
}
