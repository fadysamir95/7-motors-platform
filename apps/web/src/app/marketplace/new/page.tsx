'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiGet, apiPostForm } from '@/lib/api';
import { newId } from '@/lib/uuid';
import type { TranslationKey } from '@/lib/i18n';
import { CAR_COLORS } from '@/lib/car-colors';
import { CONDITION_OPTIONS, conditionParts, toggleCondition } from '@/lib/car-condition';
import { normalizeEgyptMobile } from '@/lib/phone';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import { ButtonLink } from '@/components/ui/Button';
import { CheckIcon, CloseIcon } from '@/components/ui/Icons';

const PHOTO_MIN = 5;
const PHOTO_MAX = 10;
const TRIM_LEVELS = ['FIRST', 'SECOND', 'THIRD', 'TOP'] as const;
const MAX_SIDE = 1600;
const MAX_BYTES = 3 * 1024 * 1024; // the API's limit per photo
const MAX_REPORT_BYTES = 5 * 1024 * 1024; // the API's limit for the optional inspection report
const REPORT_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];

const field =
  'mt-1.5 h-12 w-full rounded-xl border border-border bg-card px-4 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40 aria-[invalid=true]:border-red-600';
const label = 'text-sm font-bold text-brand-ink';
const errorText = 'mt-1 text-sm font-semibold text-red-700';

/** The words the API accepts (and the marketplace filters on), with what the shopper reads. */
const TRANSMISSIONS: [string, TranslationKey][] = [['Manual', 'valManual'], ['Automatic', 'valAutomatic']];
const FUELS: [string, TranslationKey][] = [['Petrol', 'valPetrol'], ['Diesel', 'valDiesel']];

type Model = { id: string; name: string };
type Photo = { id: string; blob: Blob; preview: string };
type Form = { modelId: string; year: string; condition: string; color: string; sellerPhone: string; sellerName: string; trafficUnit: string; trimLevel: string; inspectionAddress: string; transmission: string; fuelType: string; mileage: string; price: string; description: string };

const BLANK: Form = { modelId: '', year: '', condition: '', color: '', sellerPhone: '', sellerName: '', trafficUnit: '', trimLevel: '', inspectionAddress: '', transmission: 'Automatic', fuelType: 'Petrol', mileage: '', price: '', description: '' };
const digits = (v: string) => v.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 10);

/** True when the first bytes are those of a PNG, JPEG or WebP: the file name and the type the browser reports come from the extension and prove nothing. */
async function looksLikeImage(file: Blob): Promise<boolean> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  return (b[0] === 0x89 && ascii(1, 4) === 'PNG') || (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP');
}

/** Loads the brand logo once; null if it cannot be loaded (the photo is then sent without a watermark). */
let logoPromise: Promise<ImageBitmap | null> | null = null;
function loadLogo(): Promise<ImageBitmap | null> {
  logoPromise ??= fetch('/brand/logo-dark-bg.png')
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('logo'))))
    .then((b) => createImageBitmap(b))
    .catch(() => null);
  return logoPromise;
}

/**
 * Stamps the logo twice: a faded one across the middle of the photo (about half as wide, hard to crop out) and a clearer
 * one in the bottom corner. Both have a soft shadow so they read on light and dark photos.
 */
function stampLogo(ctx: CanvasRenderingContext2D, logo: ImageBitmap, width: number, height: number) {
  const draw = (w: number, x: number, y: number, alpha: number, blur: number) => {
    const h = Math.round((w * logo.height) / logo.width);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = blur;
    ctx.drawImage(logo, x, y - h / 2, w, h);
    ctx.restore();
  };
  const center = Math.max(120, Math.round(width * 0.5));
  draw(center, Math.round((width - center) / 2), Math.round(height / 2), 0.22, Math.round(center * 0.03));
  const corner = Math.max(80, Math.round(width * 0.24));
  const margin = Math.round(width * 0.025);
  const cornerH = Math.round((corner * logo.height) / logo.width);
  draw(corner, width - corner - margin, height - margin - cornerH / 2, 0.85, Math.round(corner * 0.06));
}

/**
 * Shrinks a phone photo (often 5-10 MB) to a JPEG of at most 1600 px on the long side, which is plenty for the
 * marketplace and far below the upload limit, and stamps the 7 MOTORS logo on it (faded in the middle, clearer in the corner). If the browser cannot decode it, the original is used only when its bytes
 * really are an accepted image and it is small enough; otherwise null.
 */
async function prepare(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const logo = await loadLogo();
    if (ctx && logo) stampLogo(ctx, logo, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (blob && blob.size <= MAX_BYTES) return blob;
  } catch {
    // fall through to the original file
  }
  return file.size <= MAX_BYTES && (await looksLikeImage(file)) ? file : null;
}

export default function NewListingPage() {
  const { t } = useLocale();
  const [form, setForm] = useState<Form>(BLANK);
  const [models, setModels] = useState<Model[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [photoNote, setPhotoNote] = useState('');
  const [report, setReport] = useState<File | null>(null);
  const [reportProblem, setReportProblem] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [reference, setReference] = useState<string | null>(null);
  const previews = useRef<string[]>([]);

  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear + 1 - 1995 }, (_, i) => String(thisYear + 1 - i));

  useEffect(() => {
    let alive = true;
    apiGet<Model[] | { items: Model[] }>('/vehicles?active=true&topLevel=true')
      .then((d) => alive && setModels((Array.isArray(d) ? d : d.items ?? []).map((m) => ({ id: m.id, name: m.name }))))
      .catch(() => alive && setProblem(t('nlError')));
    return () => {
      alive = false;
    };
    // The language only changes the message, not whether the list loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Object URLs hold the photos in memory until they are released.
  useEffect(() => {
    const list = previews.current;
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const clear = (key: string) => setErrors((er) => (key in er ? Object.fromEntries(Object.entries(er).filter(([k]) => k !== key)) : er));
  const set = (key: keyof Form, numeric = false) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [key]: numeric ? digits(e.target.value) : e.target.value }));
    clear(key);
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setPhotoNote('');
    const room = PHOTO_MAX - photos.length;
    const picked = Array.from(files);
    const added: Photo[] = [];
    let unreadable = false;
    for (const file of picked.slice(0, Math.max(0, room))) {
      const blob = await prepare(file);
      if (!blob) {
        unreadable = true;
        continue;
      }
      const preview = URL.createObjectURL(blob);
      previews.current.push(preview);
      added.push({ id: newId(), blob, preview });
    }
    setPhotos((list) => [...list, ...added].slice(0, PHOTO_MAX));
    clear('photos');
    if (unreadable) setPhotoNote(t('nlPhotoBad'));
    else if (picked.length > room) setPhotoNote(t('nlPhotoExtra'));
  };

  // Moves a photo to the first place: the first photo is the main one.
  const makeMain = (id: string) => {
    setPhotos((list) => {
      const picked = list.find((p) => p.id === id);
      return picked ? [picked, ...list.filter((p) => p.id !== id)] : list;
    });
    setPhotoNote('');
  };

  const removePhoto = (id: string) => {
    setPhotos((list) => {
      const gone = list.find((p) => p.id === id);
      if (gone) {
        URL.revokeObjectURL(gone.preview);
        previews.current = previews.current.filter((u) => u !== gone.preview);
      }
      return list.filter((p) => p.id !== id);
    });
    setPhotoNote('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const next: Record<string, string> = {};
    if (!form.modelId) next.modelId = t('prRequired');
    if (!form.year) next.year = t('prRequired');
    if (!form.price || Number(form.price) <= 0) next.price = t('nlPriceInvalid');
    if (form.mileage === '') next.mileage = t('nlMileageInvalid');
    if (!form.color) next.color = t('prRequired');
    if (!form.condition) next.condition = t('prRequired');
    if (form.sellerName.trim().length < 2) next.sellerName = t('prRequired');
    if (!normalizeEgyptMobile(form.sellerPhone)) next.sellerPhone = t('prPhoneInvalid');
    if (form.trafficUnit.trim().length < 2) next.trafficUnit = t('prRequired');
    if (!form.trimLevel) next.trimLevel = t('prRequired');
    if (form.inspectionAddress.trim().length < 3) next.inspectionAddress = t('prRequired');
    if (photos.length < PHOTO_MIN || photos.length > PHOTO_MAX) next.photos = t('nlPhotosNeed');
    setErrors(next);
    setProblem('');
    const first = Object.keys(next)[0];
    if (first) {
      document.getElementById(first === 'photos' ? 'nl-photos' : `nl-${first}`)?.focus();
      return;
    }

    setSending(true);
    try {
      const body = new FormData();
      (['modelId', 'year', 'price', 'mileage', 'transmission', 'fuelType', 'condition', 'color', 'trimLevel'] as const).forEach((k) => body.append(k, form[k]));
      body.append('sellerName', form.sellerName.trim());
      body.append('trafficUnit', form.trafficUnit.trim());
      body.append('inspectionAddress', form.inspectionAddress.trim());
      body.append('sellerPhone', normalizeEgyptMobile(form.sellerPhone) ?? form.sellerPhone);
      if (form.description.trim()) body.append('description', form.description.trim());
      photos.forEach((p, i) => body.append('photos', p.blob, `photo-${i + 1}.jpg`));
      if (report) body.append('report', report, report.name);
      const res = await apiPostForm<{ id: string }>('/marketplace/listings', body);
      setReference(String(res.id).slice(0, 8).toUpperCase());
      window.scrollTo({ top: 0 });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setProblem(/"statusCode":429/.test(message) ? t('nlTooMany') : t('nlError'));
    } finally {
      setSending(false);
    }
  };

  const reset = () => {
    previews.current.forEach((u) => URL.revokeObjectURL(u));
    previews.current = [];
    setForm(BLANK);
    setPhotos([]);
    setPhotoNote('');
    setReport(null);
    setReportProblem('');
    setErrors({});
    setProblem('');
    setReference(null);
  };

  if (reference) {
    return (
      <div className="container-xl py-10 md:py-14">
        <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-8 text-center shadow-sm" role="status">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-lime text-brand-ink">
            <CheckIcon width={26} height={26} strokeWidth={2.5} />
          </div>
          <h1 className="mt-4 font-display text-2xl font-extrabold text-brand-ink md:text-3xl">{t('nlOkTitle')}</h1>
          <p className="mt-2 text-muted">{t('nlOkDesc')}</p>
          <p className="mt-4 text-sm text-muted">
            {t('prRef')}: <span className="font-mono font-bold text-brand-ink" dir="ltr">{reference}</span>
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/marketplace" size="lg">{t('nlViewMarket')}</ButtonLink>
            <button type="button" onClick={reset} className="inline-flex h-12 items-center justify-center rounded-lg border border-border px-6 font-semibold text-brand-ink transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
              {t('nlAnother')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const select = (id: string, key: keyof Form, labelKey: TranslationKey, options: [string, string][], placeholder?: string) => (
    <div>
      <label htmlFor={id} className={label}>{t(labelKey)}</label>
      <select id={id} className={field} value={form[key]} onChange={set(key)} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `${id}-err` : undefined}>
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
      {errors[key] ? <p id={`${id}-err`} className={errorText}>{errors[key]}</p> : null}
    </div>
  );

  const number = (id: string, key: 'price' | 'mileage', labelKey: TranslationKey, suffix: string) => (
    <div>
      <label htmlFor={id} className={label}>{t(labelKey)}</label>
      <div className="relative">
        <input id={id} inputMode="numeric" dir="ltr" autoComplete="off" className={`${field} pr-16 text-left`} value={form[key]} onChange={set(key, true)} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `${id}-err` : undefined} />
        <span className="pointer-events-none absolute right-4 top-1/2 mt-[3px] -translate-y-1/2 text-sm font-bold text-muted">{suffix}</span>
      </div>
      {errors[key] ? <p id={`${id}-err`} className={errorText}>{errors[key]}</p> : null}
    </div>
  );

  return (
    <div className="container-xl py-10 md:py-14">
      <div className="mx-auto max-w-3xl">
        <h1 className="font-display text-3xl font-extrabold text-brand-ink md:text-4xl">{t('submitListing')}</h1>
        <div className="mt-3 h-1 w-14 rounded-full bg-brand-lime-dark" aria-hidden="true" />
        <p className="mt-4 max-w-2xl text-lg text-slate-600">{t('nlSub')}</p>

        <form onSubmit={submit} noValidate className="mt-8 space-y-6">
          <section aria-labelledby="nl-car" className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <h2 id="nl-car" className="text-lg font-extrabold text-brand-ink">{t('nlSecCar')}</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {select('nl-modelId', 'modelId', 'model', models.map((m) => [m.id, m.name]), t('nlPickModel'))}
              {select('nl-year', 'year', 'year', years.map((y) => [y, y]), '—')}
              {select('nl-color', 'color', 'nlColor', CAR_COLORS.map(([v, k]) => [v, t(k)]), t('nlColorPick'))}
            </div>
            <fieldset id="nl-condition" tabIndex={-1} aria-describedby={errors.condition ? 'nl-condition-err' : 'nl-condition-hint'} className="focus:outline-none">
              <legend className={label}>{t('condition')}</legend>
              <p id="nl-condition-hint" className="mt-1 text-sm text-muted">{t('nlConditionHint')}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {CONDITION_OPTIONS.map(([value, key]) => {
                  const on = conditionParts(form.condition).includes(value);
                  return (
                    <label key={value} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-2 text-base font-semibold text-brand-ink transition ${on ? 'border-brand-ink bg-brand-lime/30' : errors.condition ? 'border-red-600 bg-card' : 'border-border bg-card hover:bg-slate-50'}`}>
                      <input type="checkbox" checked={on} onChange={() => { setForm((f) => ({ ...f, condition: toggleCondition(f.condition, value) })); clear('condition'); }} className="h-5 w-5 accent-brand-ink" />
                      {t(key)}
                    </label>
                  );
                })}
              </div>
              {errors.condition ? <p id="nl-condition-err" className={errorText}>{errors.condition}</p> : null}
            </fieldset>
          </section>

          <section aria-labelledby="nl-specs" className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <h2 id="nl-specs" className="text-lg font-extrabold text-brand-ink">{t('nlSecSpecs')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {select('nl-transmission', 'transmission', 'transmission', TRANSMISSIONS.map(([v, k]) => [v, t(k)]))}
              {select('nl-fuelType', 'fuelType', 'fuelType', FUELS.map(([v, k]) => [v, t(k)]))}
              {number('nl-mileage', 'mileage', 'mileage', t('km'))}
              {number('nl-price', 'price', 'askingPrice', 'EGP')}
              {select('nl-trimLevel', 'trimLevel', 'nlTrim', TRIM_LEVELS.map((v) => [v, t(`trim${v}` as TranslationKey)]), t('nlTrimPick'))}
            </div>
            <div>
              <label htmlFor="nl-description" className={label}>{t('description')}</label>
              <textarea id="nl-description" rows={4} maxLength={2000} className={`${field} h-auto py-3`} value={form.description} onChange={set('description')} placeholder={t('nlDescPh')} />
            </div>
          </section>

          <section aria-labelledby="nl-seller" className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <h2 id="nl-seller" className="text-lg font-extrabold text-brand-ink">{t('nlSecSeller')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="nl-sellerName" className={label}>{t('nlSellerName')}</label>
                <input id="nl-sellerName" autoComplete="name" maxLength={80} className={field} value={form.sellerName} onChange={set('sellerName')} aria-invalid={Boolean(errors.sellerName)} aria-describedby={errors.sellerName ? 'nl-sellerName-err' : undefined} />
                {errors.sellerName ? <p id="nl-sellerName-err" className={errorText}>{errors.sellerName}</p> : null}
              </div>
              <div>
                <label htmlFor="nl-sellerPhone" className={label}>{t('nlSellerPhone')}</label>
                <input id="nl-sellerPhone" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" className={`${field} text-left`} value={form.sellerPhone} onChange={set('sellerPhone')} aria-invalid={Boolean(errors.sellerPhone)} aria-describedby="nl-sellerPhone-hint" />
                <p id="nl-sellerPhone-hint" className="mt-1 text-xs text-muted">{t('nlSellerPhoneHint')}</p>
                {errors.sellerPhone ? <p className={errorText}>{errors.sellerPhone}</p> : null}
              </div>
              <div>
                <label htmlFor="nl-trafficUnit" className={label}>{t('nlTrafficUnit')}</label>
                <input id="nl-trafficUnit" maxLength={80} className={field} value={form.trafficUnit} onChange={set('trafficUnit')} aria-invalid={Boolean(errors.trafficUnit)} />
                {errors.trafficUnit ? <p className={errorText}>{errors.trafficUnit}</p> : null}
              </div>
              <div>
                <label htmlFor="nl-inspectionAddress" className={label}>{t('nlAddress')}</label>
                <input id="nl-inspectionAddress" autoComplete="street-address" maxLength={200} className={field} value={form.inspectionAddress} onChange={set('inspectionAddress')} aria-invalid={Boolean(errors.inspectionAddress)} aria-describedby="nl-inspectionAddress-hint" />
                <p id="nl-inspectionAddress-hint" className="mt-1 text-xs text-muted">{t('nlAddressHint')}</p>
                {errors.inspectionAddress ? <p className={errorText}>{errors.inspectionAddress}</p> : null}
              </div>
            </div>
          </section>

          <section aria-labelledby="nl-photos-title" className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="nl-photos-title" className="text-lg font-extrabold text-brand-ink">{t('nlSecPhotos')}</h2>
              <span className="text-sm font-bold text-brand-ink" aria-live="polite">{t('nlPhotosCount').replace('{n}', String(photos.length))}</span>
            </div>
            <p className="mt-1 text-sm text-muted">{t('nlPhotosHint')}</p>

            <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
              {Array.from({ length: Math.max(PHOTO_MIN, Math.min(PHOTO_MAX, photos.length + 1)) }).map((_, i) => {
                const photo = photos[i];
                return (
                  <li key={photo?.id ?? `empty-${i}`} className="relative aspect-square overflow-hidden rounded-xl border border-dashed border-border bg-slate-50">
                    {photo ? (
                      <>
                        {/* A preview of a file on this device (blob address): next/image has nothing to optimise. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo.preview} alt={t('nlPhotoN').replace('{n}', String(i + 1))} className="h-full w-full object-cover" />
                        {i === 0 ? <span className="absolute start-2 top-2 rounded-full bg-brand-lime px-2 py-0.5 text-xs font-extrabold text-brand-ink shadow">{t('nlMain')}</span> : null}
                        <button type="button" onClick={() => removePhoto(photo.id)} aria-label={t('nlRemovePhoto').replace('{n}', String(i + 1))} className="absolute end-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-brand-ink/80 text-brand-bone transition hover:bg-brand-ink focus-visible:outline-2 focus-visible:outline-brand-lime">
                          <CloseIcon width={14} height={14} />
                        </button>
                        {i > 0 ? <button type="button" onClick={() => makeMain(photo.id)} className="absolute inset-x-2 bottom-2 rounded-lg bg-brand-ink/85 px-2 py-1.5 text-xs font-bold text-brand-bone transition hover:bg-brand-ink focus-visible:outline-2 focus-visible:outline-brand-lime">{t('nlMakeMain')}</button> : null}
                      </>
                    ) : (
                      <span className="grid h-full w-full place-items-center text-xl font-bold text-slate-300" aria-hidden="true">{i + 1}</span>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="mt-4">
              <label htmlFor="nl-photos" className={`inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border px-5 text-sm font-bold text-brand-ink transition hover:bg-slate-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink ${photos.length >= PHOTO_MAX ? 'pointer-events-none opacity-50' : ''}`}>
                <span aria-hidden="true" className="text-lg leading-none">+</span>{t('nlAddPhotos')}
                <input
                  id="nl-photos"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={photos.length >= PHOTO_MAX}
                  className="sr-only"
                  aria-invalid={Boolean(errors.photos)}
                  aria-describedby={errors.photos ? 'nl-photos-err' : undefined}
                  onChange={(e) => {
                    void addPhotos(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {photoNote ? <p role="status" className="mt-2 text-sm font-semibold text-amber-800">{photoNote}</p> : null}
            {errors.photos ? <p id="nl-photos-err" className={errorText}>{errors.photos}</p> : null}
          </section>

          <section aria-labelledby="nl-report-title" className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <h2 id="nl-report-title" className="text-lg font-extrabold text-brand-ink">{t('nlReportTitle')}</h2>
            <p className="mt-1 text-sm text-muted">{t('nlReportHint')}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <label htmlFor="nl-report" className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border px-5 text-sm font-bold text-brand-ink transition hover:bg-slate-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink">
                <span aria-hidden="true" className="text-lg leading-none">+</span>{t('nlReportAdd')}
                <input
                  id="nl-report"
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  className="sr-only"
                  aria-describedby={reportProblem ? 'nl-report-err' : undefined}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    if (!file) return;
                    if (!REPORT_TYPES.includes(file.type)) { setReportProblem(t('nlReportBad')); return; }
                    if (file.size > MAX_REPORT_BYTES) { setReportProblem(t('nlReportBig')); return; }
                    setReportProblem('');
                    setReport(file);
                  }}
                />
              </label>
              {report ? (
                <span className="inline-flex max-w-full items-center gap-2 rounded-lg bg-brand-lime/30 px-3 py-2 text-sm font-semibold text-brand-ink">
                  <span className="truncate" dir="auto">{report.name}</span>
                  <button type="button" onClick={() => setReport(null)} aria-label={t('nlReportRemove')} className="grid h-6 w-6 shrink-0 place-items-center rounded-full hover:bg-brand-ink/10 focus-visible:outline-2 focus-visible:outline-brand-ink">×</button>
                </span>
              ) : null}
            </div>
            {reportProblem ? <p id="nl-report-err" role="alert" className={errorText}>{reportProblem}</p> : null}
          </section>

          {Object.keys(errors).length > 0 ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{t('nlFix')}</p> : null}
          {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}

          <button type="submit" disabled={sending} aria-busy={sending} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-70">
            {sending ? (<><CarLoader size="xs" className="[&>svg]:w-9" />{t('nlSending')}</>) : t('submitListing')}
          </button>
          <p className="text-center text-sm text-muted">
            <Link href="/marketplace" className="font-bold text-brand-ink underline underline-offset-4">{t('nlViewMarket')}</Link>
          </p>
        </form>
      </div>
    </div>
  );
}
