'use client';
import { useLocale } from '@/components/LocaleProvider';
import { carLabel, openMyCar, useMyCar } from '@/lib/my-car';

const CarIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 16V11l2-5h10l2 5v5" />
    <path d="M3 16h18v2a1 1 0 0 1-1 1h-1.5a1 1 0 0 1-1-1v-1H6.5v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2z" />
    <circle cx="7.5" cy="13" r="0.8" />
    <circle cx="16.5" cy="13" r="0.8" />
  </svg>
);

/** Opens the "my car" dialog. `bar` is the header icon (tablet and up); `menu` is the row of the phone menu. */
export default function MyCarButton({ variant, onOpen }: { variant: 'bar' | 'menu'; onOpen?: () => void }) {
  const { t } = useLocale();
  const car = useMyCar();
  const label = car ? carLabel(car) : t('mcTitle');
  const open = () => {
    onOpen?.();
    openMyCar();
  };
  if (variant === 'menu') {
    return (
      <button type="button" onClick={open} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-start text-base font-medium text-brand-bone/90 transition hover:bg-white/5">
        <CarIcon />
        <span className="min-w-0 truncate">{car ? `${t('mcTitle')}: ${label}` : t('mcTitle')}</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      aria-label={car ? `${t('mcTitle')}: ${label}` : t('mcTitle')}
      title={label}
      className={`hidden h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-bold transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime sm:inline-flex ${car ? 'text-brand-lime' : 'text-brand-bone/90'}`}
    >
      <CarIcon />
      <span className="hidden max-w-[9rem] truncate 2xl:inline">{label}</span>
    </button>
  );
}
