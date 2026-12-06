'use client';
import { useLocale } from '@/components/LocaleProvider';
import { CarIcon } from '@/components/ui/Icons';
import { carLabel, openMyCar, useMyCar } from '@/lib/my-car';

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
