'use client';
import { useState } from 'react';
import { apiUpload, assetUrl } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import { CarIcon } from '@/components/ui/Icons';

export const GALLERY_SIZE = 5;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LABELS = ['vgFront', 'vgRear', 'vgSide', 'vgInterior', 'vgDashboard'] as const;

/** The five photo slots of a vehicle version. A slot holds the address of an uploaded photo, or null while it is empty. */
export type GallerySlots = (string | null)[];
export const emptySlots = (): GallerySlots => Array.from({ length: GALLERY_SIZE }, () => null);

const small =
  'inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-40 disabled:hover:bg-transparent';

/**
 * Exactly five labelled photo slots (front, rear, side, interior, dashboard). Each photo is uploaded as soon as it is
 * chosen (the type and size are checked here first and again by the server); the first slot is the primary photo. A photo
 * can be replaced, removed and uploaded again, or moved to the neighbouring position.
 */
export default function VehicleGalleryField({ slots, onChange, onBusyChange }: { slots: GallerySlots; onChange: (next: GallerySlots) => void; onBusyChange?: (busy: boolean) => void }) {
  const { t } = useLocale();
  const [busy, setBusy] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<number, string>>({});

  const fail = (i: number, message: string) => setErrors((e) => ({ ...e, [i]: message }));
  const clear = (i: number) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => Number(k) !== i)));

  const put = (i: number, value: string | null) => onChange(slots.map((s, k) => (k === i ? value : s)));

  const choose = async (i: number, file: File | undefined) => {
    if (!file || busy !== null) return;
    clear(i);
    if (!IMAGE_TYPES.includes(file.type)) return fail(i, t('admVehicleImageType'));
    if (file.size > MAX_IMAGE_BYTES) return fail(i, t('admVehicleImageTooBig'));
    setBusy(i);
    onBusyChange?.(true);
    try {
      const res = await apiUpload<{ url: string }>('/vehicles/images', file);
      put(i, res.url);
    } catch {
      fail(i, t('admVehicleSlotFailed'));
    } finally {
      setBusy(null);
      onBusyChange?.(false);
    }
  };

  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= slots.length) return;
    const next = [...slots];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <fieldset>
      <legend className="text-sm font-bold text-brand-ink">{t('admVehicleGalleryTitle')}</legend>
      <p className="mt-1 text-xs text-muted">{t('admVehicleGalleryHint')}</p>
      <ul className="mt-3 space-y-3">
        {slots.map((url, i) => (
          <li key={i} className="flex gap-3 rounded-xl border border-border bg-card p-3">
            <div className="relative aspect-[4/3] w-28 shrink-0 overflow-hidden rounded-lg bg-slate-100 sm:w-36">
              {url ? (
                // Photos just uploaded to our own API: a plain preview is enough here.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={assetUrl(url)} alt={t(LABELS[i])} className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center text-brand-ink/30" aria-hidden="true"><CarIcon width={32} height={32} strokeWidth={1.2} /></div>
              )}
              {i === 0 ? <span className="absolute start-1 top-1 rounded-full bg-brand-lime px-2 py-0.5 text-[11px] font-extrabold text-brand-ink">{t('admVehicleSlotPrimary')}</span> : null}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-brand-ink"><span dir="ltr">{i + 1}.</span> {t(LABELS[i])}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label className={`${small} cursor-pointer focus-within:outline-2 focus-within:outline-brand-ink ${busy !== null ? 'pointer-events-none opacity-50' : ''}`}>
                  {busy === i ? t('admVehicleSlotUploading') : url ? t('admVehicleSlotReplace') : t('admVehicleSlotChoose')}
                  <input suppressHydrationWarning type="file" accept={IMAGE_TYPES.join(',')} className="sr-only" disabled={busy !== null} aria-label={`${url ? t('admVehicleSlotReplace') : t('admVehicleSlotChoose')}: ${t(LABELS[i])}`} onChange={(e) => { void choose(i, e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {url ? <button type="button" onClick={() => { clear(i); put(i, null); }} disabled={busy !== null} className={`${small} text-red-700`}>{t('admVehicleSlotRemove')}</button> : null}
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0 || busy !== null} aria-label={`${t('admVehicleSlotEarlier')}: ${t(LABELS[i])}`} className={small}>↑</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === slots.length - 1 || busy !== null} aria-label={`${t('admVehicleSlotLater')}: ${t(LABELS[i])}`} className={small}>↓</button>
              </div>
              {errors[i] ? <p role="alert" className="mt-1.5 text-sm font-semibold text-red-700">{errors[i]}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
