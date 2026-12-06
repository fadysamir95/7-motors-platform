'use client';
import Link from 'next/link';
import { useLocale } from '@/components/LocaleProvider';
import { useFavorites } from '@/lib/favorites';

const Heart = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 4.8 6.9 4.8c1.9 0 3.5 1 5.1 3 1.6-2 3.2-3 5.1-3 3.3 0 5.2 3.2 4.1 6.4-1.7 4.7-9.2 9.3-9.2 9.3z" />
  </svg>
);

/** Link to /favorites with the saved count. `bar` is the header icon (tablet and up); `menu` is the phone-menu row. */
export default function FavoritesLink({ variant, onOpen }: { variant: 'bar' | 'menu'; onOpen?: () => void }) {
  const { t } = useLocale();
  const count = useFavorites().length;
  const label = count > 0 ? t('favNavLabel').replace('{n}', String(count)) : t('favTitle');
  if (variant === 'menu') {
    return (
      <Link href="/favorites" onClick={onOpen} className="flex w-full items-center gap-3 rounded-lg px-3 py-3 text-base font-medium text-brand-bone/90 transition hover:bg-white/5">
        <Heart />
        <span>{t('favTitle')}</span>
        {count > 0 ? <span className="ms-auto grid h-6 min-w-6 place-items-center rounded-full bg-brand-lime px-1.5 text-xs font-extrabold text-brand-ink">{count}</span> : null}
      </Link>
    );
  }
  return (
    <Link
      href="/favorites"
      aria-label={label}
      title={t('favTitle')}
      className="relative hidden h-10 w-10 place-items-center rounded-lg text-brand-bone/90 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime sm:grid lg:w-8 xl:w-10"
    >
      <Heart />
      {count > 0 ? <span className="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand-lime px-1 text-[0.7rem] font-extrabold leading-none text-brand-ink">{count}</span> : null}
    </Link>
  );
}
