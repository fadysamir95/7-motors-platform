'use client';
import { useLocale } from '@/components/LocaleProvider';
import { toggleFavorite, useFavorites } from '@/lib/favorites';
import { showToast } from '@/lib/toast';

/** The heart that saves a part to the favourites list (this browser only). Must not sit inside a link or another button. */
export default function FavoriteButton({ productId, className = '' }: { productId: string; className?: string }) {
  const { t } = useLocale();
  const saved = useFavorites().includes(productId);
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? t('favRemove') : t('favAdd')}
      title={saved ? t('favRemove') : t('favAdd')}
      onClick={(e) => {
        e.stopPropagation();
        const now = toggleFavorite(productId);
        showToast({ message: now ? t('favAdded') : t('favRemoved'), tone: 'success' });
      }}
      className={`grid h-9 w-9 place-items-center rounded-full border border-border bg-card/95 shadow-sm backdrop-blur transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${saved ? 'text-red-600' : 'text-brand-ink/70 hover:text-red-600'} ${className}`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill={saved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 20.5s-7.5-4.6-9.2-9.3C1.7 8 3.6 4.8 6.9 4.8c1.9 0 3.5 1 5.1 3 1.6-2 3.2-3 5.1-3 3.3 0 5.2 3.2 4.1 6.4-1.7 4.7-9.2 9.3-9.2 9.3z" />
      </svg>
    </button>
  );
}
