'use client';
import { useLocale } from '@/components/LocaleProvider';

/**
 * "2008 – 2016" for a vehicle version, from the years saved in the database. A version with no last year is still
 * produced, so the end reads "Present" (never a made-up year). The three parts sit in a fixed left-to-right row, so the
 * Arabic word for "present" cannot swap places with the numbers. Nothing is shown for a version without a first year.
 */
export default function YearRange({ from, to, className = '' }: { from?: number | null; to?: number | null; className?: string }) {
  const { t } = useLocale();
  if (!from) return null;
  return (
    <span dir="ltr" className={`flex w-fit items-baseline gap-1.5 ${className}`}>
      <span>{from}</span>
      <span aria-hidden="true">–</span>
      <span>{to ?? t('vehYearsNow')}</span>
    </span>
  );
}
