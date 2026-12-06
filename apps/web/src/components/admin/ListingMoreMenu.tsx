'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';

export type MoreItem = { label: string; onSelect: () => void; danger?: boolean };

/** A "⋯" button that opens a short list of the less common actions. Closes on Esc, on a click outside, and after a choice. */
export default function ListingMoreMenu({ items, disabled }: { items: MoreItem[]; disabled?: boolean }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={t('admMore')}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="grid h-10 w-10 place-items-center rounded-lg border border-border text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {open ? (
        <ul id={menuId} className="absolute bottom-full end-0 z-20 mb-2 min-w-48 overflow-hidden rounded-xl border border-border bg-card py-1 shadow-lg">
          {items.map((item) => (
            <li key={item.label}>
              <button
                type="button"
                onClick={() => { setOpen(false); item.onSelect(); }}
                className={`block w-full px-4 py-2.5 text-start text-sm font-bold transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink ${item.danger ? 'text-red-700 hover:bg-red-50' : 'text-brand-ink'}`}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
