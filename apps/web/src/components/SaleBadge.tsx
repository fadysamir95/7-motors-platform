'use client';
import { useLocale } from '@/components/LocaleProvider';

/**
 * The "X% off" mark. The number and its percent sign are one left-to-right unit, so the sign cannot jump to the
 * other side of the badge when the surrounding text runs right to left.
 */
export default function SaleBadge({ percent, className = 'text-xs' }: { percent: number; className?: string }) {
  const { t } = useLocale();
  const [before, after = ''] = t('ptOff').split('{n}%');
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-red-600 px-1.5 py-0.5 font-extrabold leading-tight text-white ${className}`}>
      {before.trim() ? <span>{before.trim()}</span> : null}
      <bdi dir="ltr">{percent}%</bdi>
      {after.trim() ? <span>{after.trim()}</span> : null}
    </span>
  );
}
