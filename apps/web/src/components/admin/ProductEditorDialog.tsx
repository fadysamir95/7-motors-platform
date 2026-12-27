'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPatch, apiPost, apiUpload } from '@/lib/api';
import { formatYears, parseYears } from '@/lib/years';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';
import { CloseIcon } from '@/components/ui/Icons';
import BrandedImageDialog, { type BrandedResult } from '@/components/admin/BrandedImageDialog';
import type { BrandedConfig } from '@/lib/branded-image';

export type EngineOption = { id: string; engineType?: { name: string } | null; generation?: { startYear: number; endYear: number | null } | null };
export type ModelOption = { id: string; name: string; parentId?: string | null; childCount?: number; yearFrom?: number | null; yearTo?: number | null; variants?: EngineOption[] };

/** The engines of a model (Megane IV, Captur): a part is linked to the engines it fits. */
const enginesOf = (m?: ModelOption) => (m?.variants ?? []).filter((v) => v.engineType);
/** An engine without production years (Captur) takes the years typed in the row. */
const needsYears = (m?: ModelOption) => enginesOf(m).some((v) => !v.generation);
/** A version that has production years (every new one) takes them as the part's years: nothing to type. */
const hasOwnYears = (m?: ModelOption) => Boolean(m?.yearFrom) && enginesOf(m).length === 0;
const versionYears = (m: ModelOption) => {
  const to = m.yearTo ?? new Date().getFullYear();
  return Array.from({ length: Math.max(0, to - m.yearFrom! + 1) }, (_, i) => m.yearFrom! + i);
};
export type CategoryOption = { id: string; slug: string; translations?: { locale: string; name: string }[] };

type FullProduct = {
  id: string;
  sku: string;
  partCode?: string | null;
  oemReference?: string | null;
  brand?: string | null;
  countryOfOrigin?: string | null;
  categoryId?: string | null;
  price: string | number;
  salePrice?: string | number | null;
  isActive: boolean;
  isPublished: boolean;
  inventory?: { lowStockThreshold?: number; lowStockIgnored?: boolean } | null;
  translations?: { locale: string; name: string; description?: string | null }[];
  images?: { url: string }[];
  originalImageUrl?: string | null;
  brandedConfig?: BrandedConfig | null;
  compatibility?: { modelId: string; years?: { year: number; variantId?: string | null }[] }[];
};

type CompatRow = { key: number; modelId: string; years: string; variantIds: string[] };
type Form = {
  sku: string;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  partCode: string;
  oemReference: string;
  brand: string;
  countryOfOrigin: string;
  categoryId: string;
  price: string;
  salePrice: string;
  stock: string;
  lowStockThreshold: string;
  lowStockIgnored: boolean;
  isPublished: boolean;
  isActive: boolean;
  images: string[];
  /** The photo the 7 MOTORS image was made from, and its settings (kept so it can be edited later). */
  originalImageUrl: string;
  brandedConfig: BrandedConfig | null;
  compat: CompatRow[];
};

const empty: Form = {
  sku: '', nameAr: '', nameEn: '', descAr: '', descEn: '', partCode: '', oemReference: '', brand: '', countryOfOrigin: '',
  categoryId: '', price: '', salePrice: '', stock: '0', lowStockThreshold: '2', lowStockIgnored: false, isPublished: true, isActive: true, images: [], originalImageUrl: '', brandedConfig: null, compat: [],
};

const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const input = 'mt-1.5 h-11 w-full rounded-xl border bg-card px-3.5 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';
const textarea = 'mt-1.5 w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

let rowKey = 0;
const toForm = (p: FullProduct): Form => {
  const tr = (locale: string) => p.translations?.find((x) => x.locale === locale);
  return {
    sku: p.sku, nameAr: tr('ar')?.name ?? '', nameEn: tr('en')?.name ?? '', descAr: tr('ar')?.description ?? '', descEn: tr('en')?.description ?? '',
    partCode: p.partCode ?? '', oemReference: p.oemReference ?? '', brand: p.brand ?? '', countryOfOrigin: p.countryOfOrigin ?? '',
    categoryId: p.categoryId ?? '', price: String(Number(p.price)), salePrice: p.salePrice ? String(Number(p.salePrice)) : '', stock: '0', lowStockThreshold: String(p.inventory?.lowStockThreshold ?? 2), lowStockIgnored: Boolean(p.inventory?.lowStockIgnored), isPublished: p.isPublished, isActive: p.isActive,
    images: (p.images ?? []).map((i) => i.url),
    originalImageUrl: p.originalImageUrl ?? '',
    brandedConfig: p.brandedConfig ?? null,
    compat: (p.compatibility ?? []).map((c) => {
      const variantIds = [...new Set((c.years ?? []).map((y) => y.variantId).filter((v): v is string => Boolean(v)))];
      return { key: ++rowKey, modelId: c.modelId, variantIds, years: formatYears([...new Set((c.years ?? []).map((y) => y.year))]) };
    }),
  };
};

function statusOf(e: unknown): number | null {
  try {
    return JSON.parse(e instanceof Error ? e.message : '').statusCode ?? null;
  } catch {
    return null;
  }
}

/**
 * Create or edit one spare part: names, codes, price, category, compatible vehicles with their years, image links
 * and visibility. For an existing part the full record is loaded first. Stock is set here only as opening stock for
 * a new part; later changes go through the stock dialog so every change leaves a movement record.
 */
export default function ProductEditorDialog({
  productId,
  models,
  categories,
  onSaved,
  onClose,
}: {
  productId: string | null;
  models: ModelOption[];
  categories: CategoryOption[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t, locale } = useLocale();
  const [form, setForm] = useState<Form>(empty);
  const [loading, setLoading] = useState(productId !== null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!productId) return;
    let alive = true;
    // Staff endpoint: the public one hides parts that are inactive or unpublished, which are exactly the ones staff edit.
    apiGet(`/admin/products/${productId}`)
      .then((p: FullProduct) => alive && (setForm(toForm(p)), setLoading(false)))
      .catch(() => alive && (setLoadFailed(true), setLoading(false)));
    return () => {
      alive = false;
    };
  }, [productId]);

  const [brandedOpen, setBrandedOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProblem, setUploadProblem] = useState('');

  /** Uploads the chosen photos one by one and adds each to the part as soon as it is stored. */
  const uploadPhotos = async (files: FileList | null) => {
    if (!files?.length || uploading) return;
    setUploading(true);
    setUploadProblem('');
    let room = MAX_IMAGES - form.images.length;
    for (const file of Array.from(files)) {
      if (room <= 0) break;
      if (!IMAGE_TYPES.includes(file.type)) { setUploadProblem(t('apImgType')); continue; }
      if (file.size > MAX_IMAGE_BYTES) { setUploadProblem(t('apImgBig')); continue; }
      try {
        const { url } = await apiUpload<{ url: string }>('/admin/products/images', file);
        setForm((f) => ({ ...f, images: [...f.images, url] }));
        room -= 1;
      } catch {
        setUploadProblem(t('apImgFail'));
      }
    }
    setUploading(false);
  };

  /**
   * Puts a generated 7 MOTORS image first. When the part already has a 7 MOTORS image it takes its place; otherwise
   * it goes in front, and if that would be more than three photos the dialog has asked for confirmation to drop the last.
   */
  const applyBranded = (r: BrandedResult) => {
    setForm((f) => {
      const rest = f.brandedConfig ? f.images.slice(1) : f.images;
      return { ...f, images: [r.url, ...rest].slice(0, MAX_IMAGES), originalImageUrl: r.originalUrl, brandedConfig: r.config };
    });
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'images')));
    setBrandedOpen(false);
  };
  /** The photo a new 7 MOTORS image would push out (null when nothing is lost). */
  const brandedReplaces = form.brandedConfig ? form.images[0] ?? null : form.images.length >= MAX_IMAGES ? form.images[MAX_IMAGES - 1] : null;

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== key)));
  };
  const categoryName = (c: CategoryOption) => c.translations?.find((x) => x.locale === locale)?.name ?? c.translations?.[0]?.name ?? c.slug;

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.sku.trim()) next.sku = t('apErrSku');
    if (!form.nameAr.trim()) next.nameAr = t('apErrName');
    if (!/^\d{1,8}(\.\d{1,2})?$/.test(form.price.trim())) next.price = t('apErrPrice');
    const sale = form.salePrice.trim();
    if (sale && !(/^\d{1,8}(\.\d{1,2})?$/.test(sale) && Number(sale) > 0 && Number(sale) < Number(form.price))) next.salePrice = t('apErrSale');
    const photoCount = form.images.map((u) => u.trim()).filter(Boolean).length;
    if (photoCount < 1) next.images = t('apErrImages');
    else if (photoCount > MAX_IMAGES) next.images = t('apImgLimit');
    const seen = new Set<string>();
    for (const row of form.compat) {
      if (!row.modelId) next.compat = t('apErrModelChoose');
      else if (seen.has(row.modelId)) next.compat = t('apErrModelTwice');
      else if (enginesOf(models.find((m) => m.id === row.modelId)).length > 0) {
        if (row.variantIds.length === 0) next.compat = t('apErrEngineChoose');
        else if (needsYears(models.find((m) => m.id === row.modelId)) && !parseYears(row.years)) next.compat = t('apErrYearsFormat');
      } else if (!hasOwnYears(models.find((m) => m.id === row.modelId)) && !parseYears(row.years)) next.compat = t('apErrYearsFormat');
      seen.add(row.modelId);
    }
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) document.getElementById(`pe-${first}`)?.focus();
    return !first;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !validate()) return;
    setSaving(true);
    setProblem(null);
    const translations = [
      { locale: 'ar', name: form.nameAr.trim(), description: form.descAr.trim() },
      { locale: 'en', name: form.nameEn.trim(), description: form.descEn.trim() },
    ]
      .filter((x) => x.name)
      .map((x) => ({ locale: x.locale, name: x.name, ...(x.description ? { description: x.description } : {}) }));
    const body = {
      sku: form.sku.trim(),
      partCode: form.partCode.trim(),
      oemReference: form.oemReference.trim(),
      brand: form.brand.trim(),
      countryOfOrigin: form.countryOfOrigin.trim(),
      categoryId: form.categoryId || null,
      price: Number(form.price),
      // Empty means no sale: null removes one that was set before.
      salePrice: form.salePrice.trim() ? Number(form.salePrice) : null,
      isPublished: form.isPublished,
      isActive: form.isActive,
      lowStockThreshold: Math.max(0, Math.floor(Number(form.lowStockThreshold) || 0)),
      lowStockIgnored: form.lowStockIgnored,
      translations,
      images: form.images.map((u) => u.trim()).filter(Boolean),
      ...(form.originalImageUrl && form.brandedConfig ? { originalImageUrl: form.originalImageUrl, brandedConfig: form.brandedConfig } : {}),
      compatibility: form.compat.map((c) => {
        const engines = enginesOf(models.find((m) => m.id === c.modelId));
        return engines.length > 0 ? { modelId: c.modelId, years: parseYears(c.years) ?? [], variantIds: c.variantIds } : { modelId: c.modelId, years: (() => { const m = models.find((x) => x.id === c.modelId); return m && hasOwnYears(m) ? versionYears(m) : parseYears(c.years) ?? []; })() };
      }),
    };
    try {
      if (productId) await apiPatch(`/products/${productId}`, body);
      else await apiPost('/products', { ...body, stock: Math.max(0, Math.floor(Number(form.stock) || 0)) });
      onSaved();
    } catch (err) {
      setProblem(statusOf(err) === 409 ? t('apErrSkuTaken') : t('apErrGeneric'));
      setSaving(false);
    }
  };

  const section = 'rounded-2xl border border-border bg-card p-4 md:p-5';
  const heading = 'text-base font-extrabold text-brand-ink';
  const label = 'text-sm font-bold text-brand-ink';

  return (
    <Modal title={productId ? t('apEditorEdit') : t('apEditorNew')} onClose={onClose} size="lg">
      {loading ? (
        <div className="grid place-items-center py-16"><CarLoader label={t('loadingLabel')} /></div>
      ) : loadFailed ? (
        <p role="alert" className="px-6 py-10 text-center font-semibold text-red-800">{t('apLoadError')}</p>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4 px-5 py-5 md:px-6">
          <section className={section}>
            <h3 className={heading}>{t('apSecBasic')}</h3>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pe-nameAr" className={label}>{t('apNameAr')}</label>
                <input suppressHydrationWarning id="pe-nameAr" dir="rtl" maxLength={200} value={form.nameAr} onChange={(e) => set('nameAr', e.target.value)} aria-invalid={Boolean(errors.nameAr)} className={`${input} ${errors.nameAr ? 'border-red-600' : 'border-border'}`} />
              </div>
              <div>
                <label htmlFor="pe-nameEn" className={label}>{t('apNameEn')}</label>
                <input suppressHydrationWarning id="pe-nameEn" dir="ltr" maxLength={200} value={form.nameEn} onChange={(e) => set('nameEn', e.target.value)} className={`${input} border-border text-start`} />
              </div>
            </div>
            {errors.nameAr ? <p className="mt-1.5 text-sm font-semibold text-red-700">{errors.nameAr}</p> : null}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pe-descAr" className={label}>{t('apDescAr')}</label>
                <textarea suppressHydrationWarning id="pe-descAr" dir="rtl" rows={3} maxLength={2000} value={form.descAr} onChange={(e) => set('descAr', e.target.value)} className={textarea} />
              </div>
              <div>
                <label htmlFor="pe-descEn" className={label}>{t('apDescEn')}</label>
                <textarea suppressHydrationWarning id="pe-descEn" dir="ltr" rows={3} maxLength={2000} value={form.descEn} onChange={(e) => set('descEn', e.target.value)} className={`${textarea} text-start`} />
              </div>
            </div>
          </section>

          <section className={section}>
            <h3 className={heading}>{t('apSecClassify')}</h3>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pe-sku" className={label}>{t('apSku')}</label>
                <input suppressHydrationWarning id="pe-sku" dir="ltr" maxLength={64} value={form.sku} onChange={(e) => set('sku', e.target.value)} aria-invalid={Boolean(errors.sku)} className={`${input} text-start ${errors.sku ? 'border-red-600' : 'border-border'}`} />
                {errors.sku ? <p className="mt-1 text-sm font-semibold text-red-700">{errors.sku}</p> : null}
              </div>
              <div>
                <label htmlFor="pe-categoryId" className={label}>{t('apCategory')}</label>
                <select suppressHydrationWarning id="pe-categoryId" value={form.categoryId} onChange={(e) => set('categoryId', e.target.value)} className={`${input} border-border`}>
                  <option value="">{t('apNoCategory')}</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{categoryName(c)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="pe-partCode" className={label}>{t('apPartCode')}</label>
                <input suppressHydrationWarning id="pe-partCode" dir="ltr" maxLength={64} value={form.partCode} onChange={(e) => set('partCode', e.target.value)} className={`${input} border-border text-start`} />
              </div>
              <div>
                <label htmlFor="pe-oemReference" className={label}>{t('apOem')}</label>
                <input suppressHydrationWarning id="pe-oemReference" dir="ltr" maxLength={64} value={form.oemReference} onChange={(e) => set('oemReference', e.target.value)} className={`${input} border-border text-start`} />
              </div>
              <div>
                <label htmlFor="pe-brand" className={label}>{t('apBrand')}</label>
                <input suppressHydrationWarning id="pe-brand" maxLength={60} value={form.brand} onChange={(e) => set('brand', e.target.value)} className={`${input} border-border`} />
              </div>
              <div>
                <label htmlFor="pe-countryOfOrigin" className={label}>{t('apOrigin')}</label>
                <input suppressHydrationWarning id="pe-countryOfOrigin" maxLength={60} value={form.countryOfOrigin} onChange={(e) => set('countryOfOrigin', e.target.value)} className={`${input} border-border`} />
              </div>
            </div>
          </section>

          <section className={section}>
            <h3 className={heading}>{t('apSecPricing')}</h3>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pe-price" className={label}>{t('apPriceLabel')}</label>
                <input suppressHydrationWarning id="pe-price" dir="ltr" inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} aria-invalid={Boolean(errors.price)} className={`${input} text-start ${errors.price ? 'border-red-600' : 'border-border'}`} />
                {errors.price ? <p className="mt-1 text-sm font-semibold text-red-700">{errors.price}</p> : null}
              </div>
              <div>
                <label htmlFor="pe-sale" className={label}>{t('apSalePrice')}</label>
                <input suppressHydrationWarning id="pe-sale" dir="ltr" inputMode="decimal" value={form.salePrice} onChange={(e) => set('salePrice', e.target.value)} aria-invalid={Boolean(errors.salePrice)} aria-describedby="pe-sale-hint" className={`${input} text-start ${errors.salePrice ? 'border-red-600' : 'border-border'}`} />
                {errors.salePrice ? <p className="mt-1 text-sm font-semibold text-red-700">{errors.salePrice}</p> : <p id="pe-sale-hint" className="mt-1 text-sm text-muted">{t('apSalePriceHint')}</p>}
              </div>
              {!productId ? (
                <div>
                  <label htmlFor="pe-stock" className={label}>{t('apOpeningStock')}</label>
                  <input suppressHydrationWarning id="pe-stock" dir="ltr" type="number" inputMode="numeric" min={0} max={1000000} value={form.stock} onChange={(e) => set('stock', e.target.value)} className={`${input} border-border text-start`} />
                </div>
              ) : (
                <p className="self-end text-sm text-muted">{t('apStockHint')}</p>
              )}
              <div>
                <label htmlFor="pe-low" className={label}>{t('apLowLevel')}</label>
                <input suppressHydrationWarning id="pe-low" dir="ltr" type="number" inputMode="numeric" min={0} max={100000} value={form.lowStockThreshold} onChange={(e) => set('lowStockThreshold', e.target.value)} aria-describedby="pe-low-hint" className={`${input} border-border text-start`} />
                <p id="pe-low-hint" className="mt-1 text-sm text-muted">{t('apLowLevelHint')}</p>
              </div>
              <label className="flex items-center gap-3 self-end pb-2 text-sm font-semibold text-brand-ink">
                <input type="checkbox" checked={form.lowStockIgnored} onChange={(e) => set('lowStockIgnored', e.target.checked)} className="h-5 w-5 accent-[var(--ink)]" />
                {t('apLowIgnore')}
              </label>
            </div>
          </section>

          <section className={section}>
            <h3 className={heading}>{t('apSecCompat')}</h3>
            <p className="mt-1 text-sm text-muted">{t('apCompatHint')}</p>
            <ul className="mt-3 space-y-3">
              {form.compat.map((row) => (
                <li key={row.key} className="grid gap-3 rounded-xl bg-slate-100 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <div>
                    <label htmlFor={`pe-model-${row.key}`} className={label}>{t('apModel')}</label>
                    <select suppressHydrationWarning id={`pe-model-${row.key}`} value={row.modelId} onChange={(e) => set('compat', form.compat.map((c) => (c.key === row.key ? { ...c, modelId: e.target.value, variantIds: [] } : c)))} className={`${input} border-border`}>
                      <option value="">{t('apChooseModel')}</option>
                      {models.filter((m) => !m.parentId && (!m.childCount || m.id === row.modelId)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      {models.filter((m) => !m.parentId && (m.childCount ?? 0) > 0).map((p) => (
                        <optgroup key={p.id} label={p.name}>
                          {models.filter((m) => m.parentId === p.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  {enginesOf(models.find((m) => m.id === row.modelId)).length > 0 ? (
                    <fieldset>
                      <legend className={label}>{t('apEngines')}</legend>
                      <div className="mt-1.5 flex flex-col gap-1.5">
                        {enginesOf(models.find((m) => m.id === row.modelId)).map((v) => (
                          <label key={v.id} className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
                            <input
                              type="checkbox"
                              checked={row.variantIds.includes(v.id)}
                              onChange={(e) => set('compat', form.compat.map((c) => (c.key === row.key ? { ...c, variantIds: e.target.checked ? [...c.variantIds, v.id] : c.variantIds.filter((x) => x !== v.id) } : c)))}
                              className="h-4 w-4"
                            />
                            <span dir="ltr">{v.engineType!.name}{v.generation ? `: ${v.generation.startYear} – ${v.generation.endYear ?? t('apPresent')}` : ''}</span>
                          </label>
                        ))}
                      </div>
                      {needsYears(models.find((m) => m.id === row.modelId)) ? (
                        <div className="mt-2">
                          <label htmlFor={`pe-years-${row.key}`} className={label}>{t('apYears')}</label>
                          <input suppressHydrationWarning id={`pe-years-${row.key}`} dir="ltr" value={row.years} placeholder={t('apYearsHint')} onChange={(ev) => set('compat', form.compat.map((c) => (c.key === row.key ? { ...c, years: ev.target.value } : c)))} className={`${input} border-border text-start`} />
                        </div>
                      ) : null}
                    </fieldset>
                  ) : hasOwnYears(models.find((m) => m.id === row.modelId)) ? (
                    <p className="self-center text-sm font-semibold text-muted" dir="ltr">{models.find((m) => m.id === row.modelId)!.yearFrom} – {models.find((m) => m.id === row.modelId)!.yearTo ?? t('apPresent')}</p>
                  ) : (
                    <div>
                      <label htmlFor={`pe-years-${row.key}`} className={label}>{t('apYears')}</label>
                      <input suppressHydrationWarning id={`pe-years-${row.key}`} dir="ltr" value={row.years} placeholder={t('apYearsHint')} onChange={(e) => set('compat', form.compat.map((c) => (c.key === row.key ? { ...c, years: e.target.value } : c)))} className={`${input} border-border text-start`} />
                    </div>
                  )}
                  <button type="button" onClick={() => set('compat', form.compat.filter((c) => c.key !== row.key))} aria-label={t('apRemove')} className="grid h-11 w-11 place-items-center rounded-xl text-brand-ink/60 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-brand-ink">
                    <CloseIcon width={18} height={18} />
                  </button>
                </li>
              ))}
            </ul>
            <div id="pe-compat" tabIndex={-1}>
              {errors.compat ? <p className="mt-2 text-sm font-semibold text-red-700">{errors.compat}</p> : null}
            </div>
            <button type="button" onClick={() => set('compat', [...form.compat, { key: ++rowKey, modelId: '', years: `2010-${new Date().getFullYear()}`, variantIds: [] }])} className="mt-3 inline-flex h-10 items-center rounded-lg border-2 border-dashed border-border px-4 text-sm font-bold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink">
              + {t('apAddModel')}
            </button>
            <button
              type="button"
              onClick={() => {
                // Every vehicle that is not in the list yet, for the same years as the default row.
                const present = new Set(form.compat.map((c) => c.modelId));
                const years = `2010-${new Date().getFullYear()}`;
                set('compat', [...form.compat, ...models.filter((m) => !present.has(m.id) && !(m.childCount ?? 0)).map((m) => ({ key: ++rowKey, modelId: m.id, years, variantIds: enginesOf(m).map((v) => v.id) }))]);
              }}
              className="mt-3 ms-3 inline-flex h-10 items-center rounded-lg border-2 border-dashed border-border px-4 text-sm font-bold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              + {t('apAddAllModels')}
            </button>
            {form.compat.length > 0 ? (
              <button
                type="button"
                onClick={() => set('compat', [])}
                className="mt-3 ms-3 inline-flex h-10 items-center rounded-lg border-2 border-dashed border-red-300 px-4 text-sm font-bold text-red-700 transition hover:border-red-600 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700"
              >
                {t('apClearModels')}
              </button>
            ) : null}
          </section>

          <section className={section}>
            <h3 className={heading}>{t('apSecImages')}</h3>
            <p className="mt-1 text-sm text-muted">{t('apImagesHint')}</p>
            <div className="mt-3 rounded-xl bg-brand-ink/5 p-3">
              <p className="text-sm text-brand-ink">{form.brandedConfig ? t('biHas') : t('biHint')}</p>
              <button type="button" onClick={() => setBrandedOpen(true)} className="mt-2 inline-flex h-10 items-center rounded-lg bg-brand-lime px-4 text-sm font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                {form.brandedConfig ? t('biEdit') : t('biOpen')}
              </button>
            </div>
            <ul id="pe-images" tabIndex={-1} className="mt-3 grid gap-3 sm:grid-cols-3">
              {form.images.map((url, i) => (
                <li key={i} className={`flex flex-col gap-2 rounded-xl border-2 p-2 ${i === 0 ? 'border-brand-ink' : 'border-border'}`}>
                  <div className="relative aspect-square overflow-hidden rounded-lg bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {url.trim() ? <img src={url.trim()} alt={`${t('apSecImages')} ${i + 1}`} referrerPolicy="no-referrer" className="h-full w-full object-cover" /> : null}
                    {i === 0 ? <span className="absolute start-1.5 top-1.5 rounded-full bg-brand-ink px-2 py-0.5 text-xs font-bold text-brand-bone">{t('apPrimary')}</span> : null}
                    <button type="button" onClick={() => set('images', form.images.filter((_, j) => j !== i))} aria-label={t('apRemove')} className="absolute end-1.5 top-1.5 grid h-8 w-8 place-items-center rounded-full bg-brand-bone/90 text-brand-ink transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-brand-ink">
                      <CloseIcon width={16} height={16} />
                    </button>
                  </div>
                  <input suppressHydrationWarning dir="ltr" aria-label={`${t('apSecImages')} ${i + 1}`} value={url} maxLength={500} placeholder="https://… / /uploads/…" onChange={(e) => set('images', form.images.map((u, j) => (j === i ? e.target.value : u)))} className={`${input} mt-0 border-border text-start text-xs`} />
                  {i > 0 ? (
                    <button type="button" onClick={() => set('images', [url, ...form.images.filter((_, j) => j !== i)])} className="h-9 rounded-lg border border-border text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">
                      {t('apMakePrimary')}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            {errors.images ? <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{errors.images}</p> : null}
            {form.images.length >= MAX_IMAGES ? <p className="mt-2 text-sm text-muted">{t('apImgLimit')}</p> : null}
            {form.images.length < MAX_IMAGES ? (
              <label className="mt-3 me-3 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-brand-ink px-4 text-sm font-bold text-brand-bone transition hover:bg-brand-ink-soft focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-ink aria-disabled:opacity-60" aria-disabled={uploading}>
                {uploading ? <CarLoader size="xs" className="[&>svg]:w-8" /> : null}
                {uploading ? t('apImgUploading') : t('apImgUpload')}
                <input suppressHydrationWarning type="file" multiple accept={IMAGE_TYPES.join(',')} disabled={uploading} className="sr-only" onChange={(e) => { void uploadPhotos(e.target.files); e.target.value = ''; }} />
              </label>
            ) : null}
            {uploadProblem ? <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{uploadProblem}</p> : null}
            {form.images.length < MAX_IMAGES ? (
              <button type="button" onClick={() => set('images', [...form.images, ''])} className="mt-3 inline-flex h-10 items-center rounded-lg border-2 border-dashed border-border px-4 text-sm font-bold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink">
                + {t('apAddImage')}
              </button>
            ) : null}
          </section>

          <section className={section}>
            <h3 className={heading}>{t('apSecVisibility')}</h3>
            <div className="mt-3 space-y-4">
              <div>
                <label className="inline-flex cursor-pointer items-center gap-2.5 font-bold text-brand-ink">
                  <input suppressHydrationWarning type="checkbox" checked={form.isPublished} onChange={(e) => set('isPublished', e.target.checked)} className="h-5 w-5 accent-[var(--ink)]" />
                  {t('apPublished')}
                </label>
                <p className="mt-1 text-sm text-muted ps-[1.875rem]">{t('apPublishedHint')}</p>
              </div>
              <div>
                <label className="inline-flex cursor-pointer items-center gap-2.5 font-bold text-brand-ink">
                  <input suppressHydrationWarning type="checkbox" checked={form.isActive} onChange={(e) => set('isActive', e.target.checked)} className="h-5 w-5 accent-[var(--ink)]" />
                  {t('apActive')}
                </label>
                <p className="mt-1 text-sm text-muted ps-[1.875rem]">{t('apActiveHint')}</p>
              </div>
              <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-brand-ink">{t('apVisibilityNote')}</p>
            </div>
          </section>

          {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}

          <div className="sticky bottom-0 -mx-5 flex flex-wrap justify-end gap-3 border-t border-border bg-background px-5 py-4 md:-mx-6 md:px-6">
            <button type="button" onClick={onClose} className="inline-flex h-12 items-center rounded-lg border-2 border-border px-6 font-semibold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{t('apCancel')}</button>
            <button type="submit" disabled={saving} className="inline-flex h-12 min-w-32 items-center justify-center rounded-lg bg-brand-lime px-8 font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">
              {saving ? t('apSaving') : t('apSave')}
            </button>
          </div>
        </form>
      )}
      {brandedOpen ? (
        <BrandedImageDialog
          nameAr={form.nameAr}
          nameEn={form.nameEn}
          original={form.originalImageUrl || null}
          config={form.brandedConfig}
          photos={form.images}
          replaces={brandedReplaces}
          onApply={applyBranded}
          onClose={() => setBrandedOpen(false)}
        />
      ) : null}
    </Modal>
  );
}
