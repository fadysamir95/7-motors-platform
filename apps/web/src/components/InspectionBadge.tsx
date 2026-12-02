'use client';
import { useLocale } from '@/components/LocaleProvider';

/**
 * Whether the seller uploaded an inspection report. The two states look clearly different so a buyer can tell at a
 * glance, and the wording only says a report exists: it never says the car was inspected.
 */
export default function InspectionBadge({ available, className = '' }: { available: boolean; className?: string }) {
  const { t } = useLocale();
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${available ? 'bg-brand-lime text-brand-ink' : 'border border-dashed border-border bg-slate-100 text-brand-ink/65'} ${className}`}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {available ? (<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 14l2 2 4-4" /></>) : (<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9.5 13.5h5" /></>)}
      </svg>
      {available ? t('irAvailable') : t('irMissing')}
    </span>
  );
}
