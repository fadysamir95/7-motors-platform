'use client';
import { useLocale } from '@/components/LocaleProvider';
import { fitState, useMyCar } from '@/lib/my-car';

type Links = Parameters<typeof fitState>[0];

/** "Fits your car" / "May not fit your car", from the car the shopper saved. Nothing is shown without a saved car. */
export default function FitBadge({ compatibility, className = '' }: { compatibility?: Links; className?: string }) {
  const { t } = useLocale();
  const car = useMyCar();
  if (!car) return null;
  const state = fitState(compatibility, car);
  if (state === 'unknown') return null;
  return (
    <p className={className}>
      <span
        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold ${state === 'fits' ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-muted'}`}
      >
        {state === 'fits' ? <span aria-hidden="true">✓</span> : null}
        {state === 'fits' ? t('mcFits') : t('mcNoFit')}
      </span>
    </p>
  );
}
