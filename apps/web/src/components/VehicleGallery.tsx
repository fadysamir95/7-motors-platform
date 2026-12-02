'use client';
import { useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import PhotoLightbox from '@/components/PhotoLightbox';

type Key = 'vgFront' | 'vgRear' | 'vgSide' | 'vgInterior' | 'vgDashboard';
/** The five required views, in the order the admin form asks for them. */
const VIEWS: Key[] = ['vgFront', 'vgRear', 'vgSide', 'vgInterior', 'vgDashboard'];

function Chevron({ className = '' }: { className?: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}><path d="M9 6l6 6-6 6" /></svg>
  );
}

const arrow =
  'absolute top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-brand-ink/70 text-brand-bone backdrop-blur transition hover:bg-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-lime disabled:opacity-30';

/**
 * The photos of a vehicle version (primary first): a large picture with previous/next buttons, a thumbnail strip, the
 * name of the view and a counter. The picture is shown whole (object-contain), so nothing important is cropped. The
 * arrow keys follow the reading direction and a tap opens the full-screen viewer. Positions 0-4 are the five required
 * views; anything after them has no view name.
 */
export default function VehicleGallery({ images, name }: { images: { url: string }[]; name: string }) {
  const { t, dir } = useLocale();
  const [index, setIndex] = useState(0);
  const [viewer, setViewer] = useState(false);
  const last = images.length - 1;
  if (images.length === 0) return null;

  const view = (i: number) => (VIEWS[i] ? t(VIEWS[i]) : '');
  const alt = (i: number) => (view(i) ? t('vgPhotoLabel').replace('{name}', name).replace('{view}', view(i)) : name);
  const go = (i: number) => setIndex(Math.min(last, Math.max(0, i)));
  // Left/right keys move in the direction the page reads: in Arabic the right arrow goes to the previous photo.
  const onKey = (e: React.KeyboardEvent) => {
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === forward) go(index + 1);
    else if (e.key === back) go(index - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(last);
    else return;
    e.preventDefault();
  };

  return (
    <section aria-label={t('vgTitle')} className="rounded-2xl border border-border bg-card p-3 md:p-4">
      <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-100 md:aspect-[16/9]" tabIndex={0} onKeyDown={onKey}>
        <button type="button" onClick={() => setViewer(true)} className="absolute inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink" aria-label={alt(index)}>
          <PhotoImage key={images[index].url} url={images[index].url} alt={alt(index)} sizes="(min-width: 1024px) 60vw, 100vw" priority={index === 0} className="object-contain" />
        </button>
        {images.length > 1 ? (
          <>
            <button type="button" onClick={() => go(index - 1)} disabled={index === 0} aria-label={t('pdPrevPhoto')} className={`${arrow} start-2`}>
              <Chevron className="rotate-180 rtl:rotate-0" />
            </button>
            <button type="button" onClick={() => go(index + 1)} disabled={index === last} aria-label={t('pdNextPhoto')} className={`${arrow} end-2`}>
              <Chevron className="rtl:rotate-180" />
            </button>
          </>
        ) : null}
        <p className="pointer-events-none absolute bottom-2 start-2 rounded-full bg-brand-ink/75 px-3 py-1 text-xs font-bold text-brand-bone" aria-live="polite">
          {view(index) ? `${view(index)} · ` : ''}<span dir="ltr">{index + 1} / {images.length}</span>
        </p>
      </div>
      {images.length > 1 ? (
        <ul className="mt-3 grid grid-cols-5 gap-2">
          {images.map((img, i) => (
            <li key={img.url}>
              <button
                type="button"
                onClick={() => go(i)}
                aria-label={alt(i)}
                aria-current={i === index}
                className={`relative block aspect-[4/3] w-full overflow-hidden rounded-lg border-2 bg-slate-100 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${i === index ? 'border-brand-ink' : 'border-transparent opacity-80 hover:opacity-100'}`}
              >
                <PhotoImage url={img.url} alt="" sizes="120px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {viewer ? <PhotoLightbox photos={images.map((img, i) => ({ url: img.url, alt: alt(i) }))} index={index} onIndex={setIndex} onClose={() => setViewer(false)} /> : null}
    </section>
  );
}
