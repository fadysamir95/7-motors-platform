'use client';
import { useCallback, useEffect, useRef } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import { CloseIcon } from '@/components/ui/Icons';

export type LightboxPhoto = { url: string; alt: string };

const SWIPE_PX = 50;

/** Points towards the end of the line when `flip` is false (right in English). */
function Chevron({ flip }: { flip: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={flip ? 'rotate-180' : ''}><path d="M9 6l6 6-6 6" /></svg>
  );
}

const round =
  'absolute top-1/2 z-10 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white backdrop-blur transition hover:bg-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-30 disabled:hover:bg-white/15';

/**
 * Full-screen photo viewer on the native <dialog> (focus stays inside, Esc and the close button dismiss it, focus returns
 * to what opened it). Previous/next with the buttons, the arrow keys (they follow the reading direction), Home/End, a
 * swipe, or a tap on a thumbnail. Mount it only while it should be open; it calls `onClose` once it has closed.
 */
export default function PhotoLightbox({ photos, index, onIndex, onClose }: { photos: LightboxPhoto[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { t, dir } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const rtl = dir === 'rtl';
  const last = photos.length - 1;
  const photo = photos[index];

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    // The page behind must not scroll while the viewer is open.
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  const go = useCallback((to: number) => onIndex(Math.min(last, Math.max(0, to))), [last, onIndex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // "Next" is to the right in English and to the left in Arabic.
      const next = rtl ? 'ArrowLeft' : 'ArrowRight';
      const prev = rtl ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === next) go(index + 1);
      else if (e.key === prev) go(index - 1);
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(last);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, index, last, rtl]);

  // The strip of thumbnails follows the photo on show.
  useEffect(() => {
    ref.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [index]);

  const onPointerUp = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(e.clientY - s.y)) return;
    // Dragging towards the start of the line moves forward: left in English, right in Arabic.
    go(index + ((dx < 0) !== rtl ? 1 : -1));
  };

  if (!photo) return null;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={t('ldPhotoOf').replace('{n}', String(index + 1)).replace('{total}', String(photos.length))}
      className="fixed inset-0 m-0 h-dvh max-h-none w-dvw max-w-none overflow-hidden bg-black/95 p-0 text-white backdrop:bg-black"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <p className="text-sm font-bold" aria-live="polite" dir="ltr">{index + 1} / {photos.length}</p>
          <button type="button" onClick={() => ref.current?.close()} aria-label={t('ldClose')} className="grid h-11 w-11 place-items-center rounded-full bg-white/15 transition hover:bg-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            <CloseIcon width={20} height={20} />
          </button>
        </div>

        <div
          className="relative min-h-0 flex-1 touch-pan-y select-none"
          onPointerDown={(e) => (start.current = { x: e.clientX, y: e.clientY })}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (start.current = null)}
        >
          <PhotoImage key={photo.url} url={photo.url} alt={photo.alt} sizes="100vw" priority className="object-contain" />
          {photos.length > 1 ? (
            <>
              <button type="button" className={`${round} start-3`} onClick={() => go(index - 1)} disabled={index === 0} aria-label={t('ldPrev')}>
                <Chevron flip={!rtl} />
              </button>
              <button type="button" className={`${round} end-3`} onClick={() => go(index + 1)} disabled={index === last} aria-label={t('ldNext')}>
                <Chevron flip={rtl} />
              </button>
            </>
          ) : null}
        </div>

        {photos.length > 1 ? (
          <ul className="flex gap-2 overflow-x-auto px-4 py-3" aria-label={t('ldThumbs')}>
            {photos.map((p, i) => (
              <li key={p.url + i} className="shrink-0">
                <button
                  type="button"
                  data-active={i === index}
                  onClick={() => go(i)}
                  aria-label={t('ldOpenPhoto').replace('{n}', String(i + 1))}
                  aria-current={i === index}
                  className={`relative block h-16 w-20 overflow-hidden rounded-lg border-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${i === index ? 'border-brand-lime' : 'border-transparent opacity-60 hover:opacity-100'}`}
                >
                  <PhotoImage url={p.url} alt="" sizes="80px" className="object-cover" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </dialog>
  );
}
