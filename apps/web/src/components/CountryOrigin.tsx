'use client';
import { useLocale } from '@/components/LocaleProvider';
import { describeOrigin } from '@/lib/country';

/**
 * "Made in <country>" as a highlighted pill, for the card and the details page. Reads the country stored on the part
 * (nothing is hardcoded); a country the list does not know is shown as typed, without a flag.
 */
export default function CountryOrigin({ value, size = 'sm', className = '' }: { value?: string | null; size?: 'sm' | 'md'; className?: string }) {
  const { t, locale } = useLocale();
  if (!value || !value.trim()) return null;
  const { name, flag, known } = describeOrigin(value, locale);
  // Arabic shows just the nationality (فرنسي، ياباني، …); English reads "Made in France". Text the list does not know is shown as typed.
  const label = locale === 'ar' || !known ? name : t('madeIn').replace('{country}', name);
  return (
    <p
      className={`inline-flex w-fit max-w-full items-center self-start gap-1.5 rounded-full border border-brand-lime-dark/40 bg-brand-lime/25 font-bold text-brand-ink ${size === 'md' ? 'px-3.5 py-1.5 text-base' : 'px-2.5 py-0.5 text-[13px]'} ${className}`}
    >
      {flag ? <span aria-hidden="true" className={size === 'md' ? 'text-xl leading-none' : 'text-base leading-none'}>{flag}</span> : null}
      <span className="truncate">{label}</span>
    </p>
  );
}
