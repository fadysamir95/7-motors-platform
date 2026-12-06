'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { showToast } from '@/lib/toast';
import { listingUrl } from '@/lib/site-url';
import { whatsappLink } from '@/lib/whatsapp';

/**
 * Share button for a car listing card: a small menu with "Share on WhatsApp" and "Copy link", usable without opening
 * the listing. It renders a button, so mount it outside any link. Nothing is sent or tracked by the site.
 */
export default function ShareListing({ listingId, carName, priceText }: { listingId: string; carName: string; priceText: string }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const url = listingUrl(listingId);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const copy = async () => {
    setOpen(false);
    try {
      await navigator.clipboard.writeText(url);
      showToast({ message: t('mkLinkCopied') });
    } catch {
      showToast({ message: t('mkLinkCopyFailed'), tone: 'error' });
    }
  };

  const item = 'flex w-full items-center gap-2 px-3 py-2.5 text-start text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink';

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label={t('mkShare')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className="grid h-11 w-11 place-items-center rounded-lg border border-border bg-card text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
          <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
        </svg>
      </button>
      {open ? (
        <div id={menuId} role="menu" className="absolute bottom-full end-0 z-20 mb-2 w-52 overflow-hidden rounded-xl border border-border bg-card shadow-lg">
          <a
            role="menuitem"
            href={whatsappLink(t('mkShareMsg').replace('{name}', carName).replace('{price}', priceText).replace('{url}', url))}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className={item}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.6.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.1 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.6-.3z" />
            </svg>
            {t('mkShareWhatsapp')}
          </a>
          <button type="button" role="menuitem" onClick={() => void copy()} className={`${item} border-t border-border`}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
            {t('mkCopyLink')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
