'use client';
import { useState } from 'react';
import { englishName } from '@/lib/part-name';
import { useLocale } from '@/components/LocaleProvider';

/**
 * The part's English name, shown only when it exists and only after a click. Parts are named in Arabic everywhere,
 * so this is the way to see the English name. `compact` is the small "EN" chip used on cards.
 */
export default function EnglishName({ translations, compact = false }: { translations?: { locale: string; name: string }[]; compact?: boolean }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const name = englishName(translations);
  if (!name) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-label={t('ptEnglishName')}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={`rounded-md border border-border font-bold text-brand-ink/70 transition hover:border-brand-ink hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${compact ? 'px-1.5 py-0.5 text-[0.7rem]' : 'px-2.5 py-1 text-xs'}`}
      >
        {compact ? 'EN' : t('ptEnglishName')}
      </button>
      {open ? <span dir="ltr" className="text-sm font-semibold text-brand-ink">{name}</span> : null}
    </span>
  );
}
