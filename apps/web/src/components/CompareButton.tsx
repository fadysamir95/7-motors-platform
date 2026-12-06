'use client';
import { useLocale } from '@/components/LocaleProvider';
import { toggleCompare, useCompare } from '@/lib/compare';
import { showToast } from '@/lib/toast';

/** Adds a part to the comparison (up to 3). Must not sit inside a link or another button. */
export default function CompareButton({ productId, className = '', label = false }: { productId: string; className?: string; label?: boolean }) {
  const { t } = useLocale();
  const chosen = useCompare().includes(productId);
  const text = chosen ? t('cmpRemove') : t('cmpAdd');
  return (
    <button
      type="button"
      aria-pressed={chosen}
      aria-label={text}
      title={text}
      onClick={(e) => {
        e.stopPropagation();
        if (toggleCompare(productId) === 'full') showToast({ message: t('cmpFull'), tone: 'error' });
      }}
      className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-full border text-sm font-bold shadow-sm transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${label ? 'px-3' : 'w-9'} ${chosen ? 'border-brand-ink bg-brand-ink text-brand-bone' : 'border-border bg-card/95 text-brand-ink/70 backdrop-blur hover:text-brand-ink'} ${className}`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M7 4v16M17 4v16M3 8l4-4 4 4M13 16l4 4 4-4" />
      </svg>
      {label ? <span>{text}</span> : null}
    </button>
  );
}
