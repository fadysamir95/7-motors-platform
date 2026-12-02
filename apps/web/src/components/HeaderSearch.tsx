'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale } from '@/components/LocaleProvider';
import { CloseIcon, SearchIcon } from '@/components/ui/Icons';

/**
 * The search icon in the header. It opens a panel under the header with one search box; submitting goes to /search,
 * which uses the same part search as the vehicle pages (name, code, brand, compatible vehicle). Esc, a click outside
 * or going to another page closes it. Must sit inside the (positioned) header, which anchors the panel.
 */
export default function HeaderSearch() {
  const { t } = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Open "for a given path", so navigating closes it (same idea as the header menu).
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const [text, setText] = useState('');
  const [hint, setHint] = useState(false);

  const close = () => setOpenAt(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenAt(null);
    };
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenAt(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (!q) {
      setHint(true);
      inputRef.current?.focus();
      return;
    }
    close();
    router.push(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <div ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpenAt(open ? null : pathname)}
        aria-label={t('hsLabel')}
        aria-expanded={open}
        aria-controls="header-search-panel"
        className={`grid h-10 w-10 place-items-center rounded-lg text-brand-bone/90 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime ${open ? 'bg-white/10 text-brand-lime' : ''}`}
      >
        <SearchIcon />
      </button>
      {open ? (
        <div id="header-search-panel" className="absolute inset-x-0 top-full border-b border-white/10 bg-brand-ink shadow-xl">
          <form onSubmit={submit} role="search" className="container-xl py-4">
            <label htmlFor="header-search-input" className="sr-only">{t('hsLabel')}</label>
            <div className="mx-auto flex max-w-3xl gap-2">
              <div className="relative min-w-0 flex-1">
                <SearchIcon width={20} height={20} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  id="header-search-input"
                  ref={inputRef}
                  suppressHydrationWarning
                  type="search"
                  enterKeyHint="search"
                  aria-describedby={hint ? 'header-search-hint' : undefined}
                  value={text}
                  maxLength={100}
                  placeholder={t('hsPlaceholder')}
                  onChange={(e) => { setText(e.target.value); setHint(false); }}
                  className="h-12 w-full rounded-xl border-2 border-transparent bg-brand-bone ps-10 pe-10 text-base text-brand-ink outline-none transition focus:border-brand-lime [&::-webkit-search-cancel-button]:hidden"
                />
                {text ? (
                  <button
                    type="button"
                    onClick={() => { setText(''); setHint(false); inputRef.current?.focus(); }}
                    aria-label={t('hsClear')}
                    className="absolute end-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-brand-ink/10 hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
                  >
                    <CloseIcon width={16} height={16} />
                  </button>
                ) : null}
              </div>
              <button type="submit" className="h-12 shrink-0 rounded-xl bg-brand-lime px-5 font-bold text-brand-ink transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-lime">
                {t('hsSubmit')}
              </button>
              <button type="button" onClick={close} aria-label={t('prClose')} className="hidden h-12 w-12 shrink-0 place-items-center rounded-xl text-brand-bone/80 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand-lime sm:grid">
                <CloseIcon width={18} height={18} />
              </button>
            </div>
            {hint ? <p id="header-search-hint" role="alert" className="mx-auto mt-2 max-w-3xl text-sm font-semibold text-red-300">{t('hsEmptyHint')}</p> : null}
          </form>
        </div>
      ) : null}
    </div>
  );
}
