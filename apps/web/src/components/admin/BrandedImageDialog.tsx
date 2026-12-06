'use client';
import { useEffect, useMemo, useState } from 'react';
import { apiPost, apiUpload, assetUrl } from '@/lib/api';
import { BrandedConfig, BrandedFeature, clamp, DEFAULT_FEATURES, ICON_KEYS, isPartUpload, MAX_FEATURES, OFFSET_LIMIT, SCALE_MAX, SCALE_MIN, type IconKey } from '@/lib/branded-image';
import type { TranslationKey } from '@/lib/i18n';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';
import { CloseIcon } from '@/components/ui/Icons';

const MAX_BYTES = 3 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const field = 'mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';
const label = 'text-sm font-bold text-brand-ink';
const small = 'inline-flex h-10 items-center justify-center rounded-lg border border-border px-3 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-50';

export type BrandedResult = { url: string; originalUrl: string; config: BrandedConfig };

/**
 * Makes the 7 MOTORS promotional image of a part: the admin picks the original photo, types the names and features and
 * moves/zooms the part; the API draws the real composition on the brand template (the preview is that same drawing,
 * smaller). Nothing is stored until "Use this image"; then the full-size image is saved and handed to the part editor.
 */
export default function BrandedImageDialog({
  nameAr: initialAr,
  nameEn: initialEn,
  original: initialOriginal,
  config,
  photos,
  replaces,
  onApply,
  onClose,
}: {
  nameAr: string;
  nameEn: string;
  original: string | null;
  config: BrandedConfig | null;
  /** The part's own uploaded photos, offered as a source. */
  photos: string[];
  /** The photo this image would take the place of (asks for a confirmation), or null. */
  replaces: string | null;
  onApply: (r: BrandedResult) => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const [original, setOriginal] = useState<string | null>(initialOriginal);
  const [nameAr, setNameAr] = useState(config?.nameAr ?? initialAr);
  const [nameEn, setNameEn] = useState(config?.nameEn ?? initialEn);
  const [features, setFeatures] = useState<BrandedFeature[]>(config?.features ?? []);
  const [removeBackground, setRemoveBackground] = useState(config?.removeBackground ?? true);
  const [scale, setScale] = useState(config?.scale ?? 1);
  const [offsetX, setOffsetX] = useState(config?.offsetX ?? 0);
  const [offsetY, setOffsetY] = useState(config?.offsetY ?? 0);
  const [uploading, setUploading] = useState(false);
  const [uploadProblem, setUploadProblem] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState('');

  const current: BrandedConfig = useMemo(
    () => ({ nameAr: nameAr.trim(), nameEn: nameEn.trim() || undefined, features: features.map((f) => ({ icon: f.icon, label: f.label.trim() })).filter((f) => f.label), scale, offsetX, offsetY, removeBackground }),
    [nameAr, nameEn, features, scale, offsetX, offsetY, removeBackground],
  );
  const key = original && current.nameAr ? JSON.stringify({ ...current, originalUrl: original }) : '';

  // Preview: the API draws the real composition. Changes wait 450 ms; an answer to an older request is ignored.
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const timer = setTimeout(() => {
      setBusy(true);
      setFailed(false);
      apiPost<{ image: string; warnings: string[] }>('/admin/products/branded-image/preview', JSON.parse(key))
        .then((r) => alive && (setPreview(r.image), setWarnings(r.warnings), setBusy(false)))
        .catch(() => alive && (setFailed(true), setBusy(false)));
    }, 450);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [key, retry]);

  const upload = async (file: File | undefined) => {
    if (!file || uploading) return;
    setUploadProblem('');
    if (!TYPES.includes(file.type)) return setUploadProblem(t('apImgType'));
    if (file.size > MAX_BYTES) return setUploadProblem(t('apImgBig'));
    setUploading(true);
    try {
      const { url } = await apiUpload<{ url: string }>('/admin/products/images', file);
      setOriginal(url);
    } catch {
      setUploadProblem(t('apImgFail'));
    }
    setUploading(false);
  };

  const apply = async () => {
    if (!key || saving || (replaces && !confirmed)) return;
    setSaving(true);
    setSaveProblem('');
    try {
      const r = await apiPost<{ url: string; originalUrl: string }>('/admin/products/branded-image', JSON.parse(key));
      onApply({ url: r.url, originalUrl: r.originalUrl, config: current });
    } catch {
      setSaveProblem(t('biErrSave'));
      setSaving(false);
    }
  };

  const setFeature = (i: number, patch: Partial<BrandedFeature>) => setFeatures((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const resetPosition = () => { setScale(1); setOffsetX(0); setOffsetY(0); };
  const ownPhotos = photos.filter((u) => isPartUpload(u) && u !== original);

  return (
    <Modal title={t('biTitle')} onClose={onClose} size="xl">
      <div className="grid gap-5 px-5 py-5 md:grid-cols-2 md:px-6">
        <div className="md:sticky md:top-20 md:self-start">
          <h3 className="text-base font-extrabold text-brand-ink">{t('biPreview')}</h3>
          <div className="relative mt-2 aspect-square w-full overflow-hidden rounded-2xl border border-border bg-brand-ink" aria-busy={busy}>
            {preview && key ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt={t('biPreview')} className="h-full w-full object-contain" />
            ) : (
              <p className="grid h-full place-items-center px-6 text-center text-sm font-semibold text-white/70">{t('biPreviewEmpty')}</p>
            )}
            {busy ? (
              <div className="absolute inset-0 grid place-items-center bg-brand-ink/55" role="status">
                <span className="grid justify-items-center gap-2 text-sm font-bold text-white"><CarLoader size="xs" />{t('biRendering')}</span>
              </div>
            ) : null}
          </div>
          {failed ? (
            <p role="alert" className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              {t('biErrPhoto')}
              <button type="button" onClick={() => setRetry((n) => n + 1)} className="font-extrabold underline underline-offset-4">{t('biRetry')}</button>
            </p>
          ) : null}
          {warnings.includes('BACKGROUND_NOT_REMOVED') && removeBackground ? <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">{t('biWarnBg')}</p> : null}
        </div>

        <div className="space-y-4">
          <section className="rounded-2xl border border-border bg-card p-4">
            <h3 className="text-base font-extrabold text-brand-ink">{t('biSecPhoto')}</h3>
            <p className="mt-1 text-sm text-muted">{t('biPhotoHint')}</p>
            <div className="mt-3 flex items-center gap-3">
              {original ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={assetUrl(original)} alt={t('biSecPhoto')} className="h-16 w-16 rounded-lg border border-border bg-white object-contain" />
              ) : null}
              <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand-ink px-4 text-sm font-bold text-brand-bone transition hover:bg-brand-ink-soft focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-ink aria-disabled:opacity-60" aria-disabled={uploading}>
                {uploading ? t('biUploading') : original ? t('biChange') : t('biUpload')}
                <input type="file" accept={TYPES.join(',')} disabled={uploading} className="sr-only" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </div>
            {ownPhotos.length ? (
              <div className="mt-3">
                <p className={label}>{t('biUseExisting')}</p>
                <ul className="mt-1.5 flex flex-wrap gap-2">
                  {ownPhotos.map((u) => (
                    <li key={u}>
                      <button type="button" onClick={() => setOriginal(u)} className="rounded-lg border border-border p-0.5 transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={assetUrl(u)} alt="" className="h-12 w-12 rounded-md bg-white object-contain" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {uploadProblem ? <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{uploadProblem}</p> : null}
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2.5 text-sm font-bold text-brand-ink">
              <input type="checkbox" checked={removeBackground} onChange={(e) => setRemoveBackground(e.target.checked)} className="h-5 w-5 accent-[var(--ink)]" />
              {t('biRemoveBg')}
            </label>
          </section>

          <section className="rounded-2xl border border-border bg-card p-4">
            <h3 className="text-base font-extrabold text-brand-ink">{t('biSecNames')}</h3>
            <label htmlFor="bi-ar" className={`${label} mt-3 block`}>{t('biNameAr')}</label>
            <input id="bi-ar" dir="rtl" maxLength={80} value={nameAr} onChange={(e) => setNameAr(e.target.value)} className={field} />
            <label htmlFor="bi-en" className={`${label} mt-3 block`}>{t('biNameEn')}</label>
            <input id="bi-en" dir="ltr" maxLength={80} value={nameEn} onChange={(e) => setNameEn(e.target.value)} className={`${field} text-start`} />
          </section>

          <section className="rounded-2xl border border-border bg-card p-4">
            <h3 className="text-base font-extrabold text-brand-ink">{t('biSecFeatures')}</h3>
            {features.length === 0 ? (
              <>
                <p className="mt-1 text-sm text-muted">{t('biFeaturesDefault')}</p>
                <button type="button" onClick={() => setFeatures(DEFAULT_FEATURES.map((f) => ({ ...f })))} className={`${small} mt-2`}>{t('biUseDefaults')}</button>
              </>
            ) : (
              <ul className="mt-3 space-y-2">
                {features.map((f, i) => (
                  <li key={i} className="grid grid-cols-[8.5rem_1fr_auto] items-end gap-2">
                    <div>
                      <label htmlFor={`bi-icon-${i}`} className="text-xs font-bold text-muted">{t('biIcon')}</label>
                      <select id={`bi-icon-${i}`} value={f.icon} onChange={(e) => setFeature(i, { icon: e.target.value as IconKey })} className="mt-1 h-11 w-full rounded-xl border border-border bg-card px-2 text-sm text-brand-ink">
                        {ICON_KEYS.map((k) => <option key={k} value={k}>{t(`biIc_${k}` as TranslationKey)}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`bi-label-${i}`} className="text-xs font-bold text-muted">{t('biFeatureLabel')}</label>
                      <input id={`bi-label-${i}`} dir="rtl" maxLength={40} value={f.label} onChange={(e) => setFeature(i, { label: e.target.value })} className="mt-1 h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-brand-ink" />
                    </div>
                    <button type="button" onClick={() => setFeatures((fs) => fs.filter((_, j) => j !== i))} aria-label={t('apRemove')} className="grid h-11 w-11 place-items-center rounded-xl text-brand-ink/60 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-brand-ink"><CloseIcon width={18} height={18} /></button>
                  </li>
                ))}
              </ul>
            )}
            {features.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {features.length < MAX_FEATURES ? <button type="button" onClick={() => setFeatures((fs) => [...fs, { icon: 'star', label: '' }])} className={small}>+ {t('biAddFeature')}</button> : null}
                <button type="button" onClick={() => setFeatures([])} className={small}>{t('biClearFeatures')}</button>
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4">
            <h3 className="text-base font-extrabold text-brand-ink">{t('biSecPosition')}</h3>
            <div className="mt-3 space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="bi-scale" className={label}>{t('biSize')}: <bdi>{Math.round(scale * 100)}%</bdi></label>
                  <span className="flex gap-1.5">
                    <button type="button" onClick={() => setScale((s) => clamp(Math.round((s - 0.1) * 100) / 100, SCALE_MIN, SCALE_MAX))} aria-label={t('biZoomOut')} className={`${small} w-10 px-0`}>−</button>
                    <button type="button" onClick={() => setScale((s) => clamp(Math.round((s + 0.1) * 100) / 100, SCALE_MIN, SCALE_MAX))} aria-label={t('biZoomIn')} className={`${small} w-10 px-0`}>+</button>
                  </span>
                </div>
                <input id="bi-scale" type="range" min={SCALE_MIN} max={SCALE_MAX} step={0.05} value={scale} onChange={(e) => setScale(Number(e.target.value))} className="mt-1 w-full accent-[var(--ink)]" />
              </div>
              <div>
                <label htmlFor="bi-x" className={label}>{t('biMoveX')}</label>
                <input id="bi-x" type="range" min={-OFFSET_LIMIT} max={OFFSET_LIMIT} step={5} value={offsetX} onChange={(e) => setOffsetX(Number(e.target.value))} className="mt-1 w-full accent-[var(--ink)]" dir="ltr" />
              </div>
              <div>
                <label htmlFor="bi-y" className={label}>{t('biMoveY')}</label>
                <input id="bi-y" type="range" min={-OFFSET_LIMIT} max={OFFSET_LIMIT} step={5} value={offsetY} onChange={(e) => setOffsetY(Number(e.target.value))} className="mt-1 w-full accent-[var(--ink)]" />
              </div>
              <button type="button" onClick={resetPosition} className={small}>{t('biReset')}</button>
            </div>
          </section>

          {replaces ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-900">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[var(--ink)]" />
              <span>{t('biReplaceWarn')} {t('biReplaceConfirm')}</span>
            </label>
          ) : null}
          {saveProblem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{saveProblem}</p> : null}
          {!current.nameAr && original ? <p className="text-sm font-semibold text-muted">{t('biNeedName')}</p> : null}

          <div className="sticky bottom-0 -mx-5 flex flex-wrap justify-end gap-3 border-t border-border bg-background px-5 py-4 md:mx-0 md:rounded-b-2xl">
            <button type="button" onClick={onClose} className="inline-flex h-12 items-center rounded-lg border-2 border-border px-6 font-semibold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{t('apCancel')}</button>
            <button type="button" onClick={() => void apply()} disabled={!key || busy || failed || saving || (Boolean(replaces) && !confirmed)} className="inline-flex h-12 min-w-40 items-center justify-center rounded-lg bg-brand-lime px-8 font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">
              {saving ? t('biUsing') : t('biUse')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
