'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { formatNumber, formatPrice } from '@/lib/format';
import type { TranslationKey } from '@/lib/i18n';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import PriceText from '@/components/PriceText';
import InspectionBadge from '@/components/InspectionBadge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Feedback';
import CarInterest from '@/components/CarInterest';
import ShareListing from '@/components/ShareListing';
import CompareCarButton from '@/components/CompareCarButton';
import { ArrowIcon, CarIcon, CloseIcon, GaugeIcon, PinIcon, TransmissionIcon } from '@/components/ui/Icons';
import { conditionLabels, conditionParts, FACTORY } from '@/lib/car-condition';
import { listingPlace } from '@/lib/governorates';

type Listing = {
  id: string;
  year: number;
  price: string | number;
  mileage: number;
  transmission: string;
  fuelType: string;
  condition: string;
  inspectionGovernorate?: string | null;
  trafficUnit?: string | null;
  model?: { name: string } | null;
  images?: { url: string }[];
  inspectionReportUrl?: string | null;
};
type Model = { id: string; name: string };
type Filters = { modelId: string; year: string; transmission: string; fuelType: string; minPrice: string; maxPrice: string; mileage: string };
type Result = { key: string; items: Listing[]; total: number; totalPages: number; failed: boolean };

const LIMIT = 12;

/** The orders the API accepts as `sortBy`; the first is the default and is not sent. */
const SORTS = [['newest', 'mkSortNewest'], ['priceAsc', 'mkSortPriceAsc'], ['priceDesc', 'mkSortPriceDesc'], ['mileageAsc', 'mkSortMileage'], ['yearDesc', 'mkSortYear']] as const;
type Sort = (typeof SORTS)[number][0];
const isSort = (v: string | null): v is Sort => SORTS.some(([s]) => s === v);
const FILTER_DELAY_MS = 400;
const BLANK: Filters = { modelId: '', year: '', transmission: '', fuelType: '', minPrice: '', maxPrice: '', mileage: '' };

/** The listing form stores these exact words, so they are also what the API filters on. */
const TRANSMISSIONS = [['Manual', 'valManual'], ['Automatic', 'valAutomatic']] as const;
const FUELS = [['Petrol', 'valPetrol'], ['Diesel', 'valDiesel']] as const;

const VALUE_LABELS: Record<string, TranslationKey> = {
  automatic: 'valAutomatic',
  manual: 'valManual',
  petrol: 'valPetrol',
  gasoline: 'valPetrol',
  diesel: 'valDiesel',
  hybrid: 'valHybrid',
  electric: 'valElectric',
};

const control =
  'mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** Only whole, positive numbers are sent: the API turns anything else into a database error. */
const digits = (value: string) => value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 10);

/** Names of the filters in the address (kept short so a shared link stays readable). */
const PARAMS: Record<keyof Filters, string> = { modelId: 'model', year: 'year', transmission: 'gear', fuelType: 'fuel', minPrice: 'min', maxPrice: 'max', mileage: 'km' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads the filters and page from an address; anything that is not a valid value is ignored, never trusted. */
function readAddress(search: string, maxYear: number): { filters: Filters; page: number; sort: Sort } {
  const q = new URLSearchParams(search);
  const filters: Filters = { ...BLANK };
  const model = q.get(PARAMS.modelId) ?? '';
  if (UUID_RE.test(model)) filters.modelId = model;
  const year = q.get(PARAMS.year) ?? '';
  if (/^\d{4}$/.test(year) && Number(year) >= 1995 && Number(year) <= maxYear) filters.year = year;
  const gear = q.get(PARAMS.transmission);
  if (TRANSMISSIONS.some(([v]) => v === gear)) filters.transmission = gear as string;
  const fuel = q.get(PARAMS.fuelType);
  if (FUELS.some(([v]) => v === fuel)) filters.fuelType = fuel as string;
  for (const k of ['minPrice', 'maxPrice', 'mileage'] as const) {
    const raw = q.get(PARAMS[k]) ?? '';
    // Plain digits only: "-5" or "12abc" are not numbers someone typed in a box, so they are ignored, not cleaned up.
    if (/^\d{1,10}$/.test(raw) && Number(raw) > 0) filters[k] = digits(raw);
  }
  const page = Number(q.get('page'));
  const sort = q.get('sort');
  return { filters, page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1, sort: isSort(sort) ? sort : 'newest' };
}

function queryOf(f: Filters, page: number, sort: Sort) {
  const q = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
  if (sort !== 'newest') q.set('sortBy', sort);
  (Object.keys(f) as (keyof Filters)[]).forEach((k) => {
    if (f[k] && !(['minPrice', 'maxPrice', 'mileage'].includes(k) && Number(f[k]) <= 0)) q.set(k, f[k]);
  });
  return q.toString();
}

export default function MarketplacePage() {
  const { t, locale } = useLocale();
  const [draft, setDraft] = useState<Filters>(BLANK);
  const [filters, setFilters] = useState<Filters>(BLANK);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [models, setModels] = useState<Model[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  // null until the address has been read (once, after the first render, so the server and first client render agree).
  const [sort, setSort] = useState<Sort | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear + 1 - 1995 }, (_, i) => String(thisYear + 1 - i));

  useEffect(() => {
    let alive = true;
    apiGet<Model[] | { items: Model[] }>('/vehicles?active=true&topLevel=true')
      .then((d) => alive && setModels((Array.isArray(d) ? d : d.items ?? []).map((m) => ({ id: m.id, name: m.name }))))
      .catch(() => undefined); // the list only narrows the search; without it the page still works
    return () => {
      alive = false;
    };
  }, []);

  // The address is read once, after the first render (reading it earlier would make the server and client disagree).
  useEffect(() => {
    const from = readAddress(window.location.search, new Date().getFullYear() + 1);
    /* eslint-disable react-hooks/set-state-in-effect */
    setDraft(from.filters);
    setFilters(from.filters);
    setPage(from.page);
    setSort(from.sort);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Keep the address in step with what is on screen, so the page can be shared, reloaded and come back to.
  useEffect(() => {
    if (sort === null) return;
    const url = new URL(window.location.href);
    for (const name of [...Object.values(PARAMS), 'page', 'sort']) url.searchParams.delete(name);
    (Object.keys(PARAMS) as (keyof Filters)[]).forEach((k) => {
      if (filters[k] && !(['minPrice', 'maxPrice', 'mileage'].includes(k) && Number(filters[k]) <= 0)) url.searchParams.set(PARAMS[k], filters[k]);
    });
    if (page > 1) url.searchParams.set('page', String(page));
    if (sort !== 'newest') url.searchParams.set('sort', sort);
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  }, [filters, page, sort]);

  // Typing in a number box waits a moment before it searches; the lists apply at once through the same path.
  useEffect(() => {
    if ((Object.keys(draft) as (keyof Filters)[]).every((k) => filters[k] === draft[k])) return;
    const timer = setTimeout(() => {
      setFilters(draft);
      setPage(1);
    }, FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, filters]);

  // The marker makes the key change once the address has been read: without it the key of an address with no filters is
  // the same before and after, the fetch below never re-runs and the page stays on its skeleton for ever.
  const key = `${queryOf(filters, page, sort ?? 'newest')}#${attempt}${sort === null ? '#waiting' : ''}`;
  useEffect(() => {
    if (sort === null) return; // wait until the address has been read
    let alive = true;
    apiGet<{ items: Listing[]; total: number }>(`/marketplace/listings?${queryOf(filters, page, sort)}`)
      .then((d) => {
        if (!alive) return;
        const totalPages = Math.max(1, Math.ceil((d.total ?? 0) / LIMIT));
        // A page number from an old address can be past the last page (listings were sold since): go to the last one.
        if (page > totalPages) {
          setPage(totalPages);
          return;
        }
        setResult({ key, items: d.items ?? [], total: d.total ?? 0, totalPages, failed: false });
      })
      .catch(() => alive && setResult({ key, items: [], total: 0, totalPages: 1, failed: true }));
    return () => {
      alive = false;
    };
    // `key` already encodes the filters, the page and the retry counter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loading = !result || result.key !== key;
  const shown = result && !result.failed ? result.items : [];
  const active = (Object.keys(draft) as (keyof Filters)[]).filter((k) => draft[k] && !(['minPrice', 'maxPrice', 'mileage'].includes(k) && Number(draft[k]) <= 0)).length;

  const chooseSort = (next: Sort) => {
    setSort(next);
    setPage(1);
  };

  const set = (k: keyof Filters, numeric = false) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((d) => ({ ...d, [k]: numeric ? digits(e.target.value) : e.target.value }));

  const clear = () => {
    setDraft(BLANK);
    setFilters(BLANK);
    setPage(1);
  };

  const goTo = (p: number) => {
    setPage(p);
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const label = (v?: string) => {
    if (!v) return '';
    const k = VALUE_LABELS[v.trim().toLowerCase()];
    return k ? t(k) : v;
  };

  return (
    <div className="container-xl py-10 md:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-3xl font-extrabold text-brand-ink md:text-4xl">{t('navMarketplace')}</h1>
          <div className="mt-3 h-1 w-14 rounded-full bg-brand-lime-dark" aria-hidden="true" />
          <p className="mt-4 text-lg text-slate-600">{t('mkSub')}</p>
        </div>
        <ButtonLink href="/marketplace/new" size="lg">
          {t('carsEmptyCta')}
          <ArrowIcon width={16} height={16} />
        </ButtonLink>
      </div>

      <section aria-labelledby="mk-filters" className="mt-8 rounded-2xl border border-border bg-card p-4 shadow-sm md:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="mk-filters" className="text-base font-extrabold text-brand-ink">
            {t('mkFilters')}
            {active > 0 ? <span className="ms-2 rounded-full bg-brand-lime px-2 py-0.5 text-xs font-extrabold text-brand-ink">{active}</span> : null}
          </h2>
          <button
            type="button"
            aria-expanded={panelOpen}
            aria-controls="mk-panel"
            aria-label={t('mkFilters')}
            onClick={() => setPanelOpen((o) => !o)}
            className="grid h-10 w-10 place-items-center rounded-lg text-brand-ink hover:bg-brand-ink/10 focus-visible:outline-2 focus-visible:outline-brand-ink md:hidden"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`transition ${panelOpen ? 'rotate-180' : ''}`}><path d="M6 9l6 6 6-6" /></svg>
          </button>
        </div>
        <div id="mk-panel" className={`${panelOpen ? 'block' : 'hidden'} md:block`}>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="mk-model" className="text-sm font-bold text-brand-ink">{t('model')}</label>
              <select id="mk-model" className={control} value={draft.modelId} onChange={set('modelId')}>
                <option value="">{t('mkAnyModel')}</option>
                {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mk-year" className="text-sm font-bold text-brand-ink">{t('year')}</label>
              <select id="mk-year" className={control} value={draft.year} onChange={set('year')}>
                <option value="">{t('mkAnyYear')}</option>
                {years.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mk-trans" className="text-sm font-bold text-brand-ink">{t('transmission')}</label>
              <select id="mk-trans" className={control} value={draft.transmission} onChange={set('transmission')}>
                <option value="">{t('mkAny')}</option>
                {TRANSMISSIONS.map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mk-fuel" className="text-sm font-bold text-brand-ink">{t('fuelType')}</label>
              <select id="mk-fuel" className={control} value={draft.fuelType} onChange={set('fuelType')}>
                <option value="">{t('mkAny')}</option>
                {FUELS.map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="mk-min" className="text-sm font-bold text-brand-ink">{t('mkPriceMin')}</label>
              <input id="mk-min" inputMode="numeric" dir="ltr" autoComplete="off" className={`${control} text-start`} value={draft.minPrice} onChange={set('minPrice', true)} />
            </div>
            <div>
              <label htmlFor="mk-max" className="text-sm font-bold text-brand-ink">{t('mkPriceMax')}</label>
              <input id="mk-max" inputMode="numeric" dir="ltr" autoComplete="off" className={`${control} text-start`} value={draft.maxPrice} onChange={set('maxPrice', true)} />
            </div>
            <div>
              <label htmlFor="mk-km" className="text-sm font-bold text-brand-ink">{t('mkMileageMax')}</label>
              <input id="mk-km" inputMode="numeric" dir="ltr" autoComplete="off" className={`${control} text-start`} value={draft.mileage} onChange={set('mileage', true)} />
            </div>
            <div className="flex items-end">
              {active > 0 ? (
                <button type="button" onClick={clear} className="inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-brand-ink underline underline-offset-4 hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">
                  <CloseIcon width={14} height={14} />{t('mkClear')}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <div ref={top} className="scroll-mt-32" />
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-muted" aria-live="polite">
          {!loading && result && !result.failed ? t('mkCount').replace('{n}', formatNumber(result.total, locale)) : ' '}
        </p>
        <label className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
          {t('mkSortBy')}
          <select value={sort ?? 'newest'} onChange={(e) => chooseSort(e.target.value as Sort)} className="h-10 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40">
            {SORTS.map(([value, key]) => (
              <option key={value} value={value}>{t(key)}</option>
            ))}
          </select>
        </label>
      </div>

      {loading && !result ? (
        <ul className="mt-3 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }).map((_, i) => (
            <li key={i} className="overflow-hidden rounded-2xl border border-border">
              <Skeleton className="aspect-[4/3] rounded-none" />
              <div className="space-y-3 p-5">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-7 w-1/2" />
                <Skeleton className="h-10 w-full" />
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {result?.failed && !loading ? (
        <div role="alert" className="mt-3 rounded-2xl border border-border bg-card px-6 py-12 text-center">
          <p className="text-lg font-extrabold text-brand-ink">{t('mkErrorTitle')}</p>
          <Button variant="secondary" className="mt-5" onClick={() => setAttempt((n) => n + 1)}>{t('mkRetry')}</Button>
        </div>
      ) : null}

      {result && !result.failed && result.items.length === 0 && !loading ? (
        <div className="mt-3 rounded-2xl border border-border bg-card px-6 py-12 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-slate-100 text-slate-400" aria-hidden="true"><CarIcon width={28} height={28} /></div>
          <p className="mt-4 text-lg font-extrabold text-brand-ink">{active > 0 ? t('mkNoMatchTitle') : t('mkEmptyTitle')}</p>
          <p className="mt-1 text-muted">{active > 0 ? t('mkNoMatchDesc') : t('mkEmptyDesc')}</p>
          {active > 0 ? (
            <Button variant="secondary" className="mt-5" onClick={clear}>{t('mkClear')}</Button>
          ) : (
            <ButtonLink href="/marketplace/new" className="mt-5">{t('carsEmptyCta')}</ButtonLink>
          )}
        </div>
      ) : null}

      {shown.length > 0 ? (
        <ul className={`mt-3 grid gap-6 transition-opacity sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          {shown.map((l, index) => {
            const title = l.model?.name?.startsWith('Renault') ? l.model.name : `Renault ${l.model?.name ?? ''}`.trim();
            const photo = l.images?.[0]?.url;
            const specs = [
              { icon: GaugeIcon, text: `${formatNumber(l.mileage, locale)} ${t('km')}` },
              { icon: TransmissionIcon, text: label(l.transmission) },
              // Where the car can be seen (the seller's governorate); older listings have none.
              { icon: PinIcon, text: listingPlace(l, locale), title: t('ldLocation') },
            ].filter((s) => s.text);
            const conditions = conditionLabels(l.condition, t);
            const isFactory = conditionParts(l.condition).includes(FACTORY);
            return (
              <li key={l.id} className="relative">
                <Link
                  href={`/marketplace/${l.id}`}
                  className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgb(30_31_28/0.06),0_12px_28px_-14px_rgb(30_31_28/0.25)] transition duration-300 hover:-translate-y-1.5 hover:shadow-[0_2px_4px_rgb(30_31_28/0.08),0_24px_44px_-18px_rgb(30_31_28/0.4)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-lime"
                >
                  <div className="relative aspect-[4/5] overflow-hidden bg-black">
                    {photo ? (
                      <PhotoImage url={photo} alt={`${title} ${l.year}`} sizes="(min-width: 1280px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" priority={index === 0} className="object-contain" />
                    ) : (
                      <div className="grid h-full w-full place-items-center bg-brand-ink text-white/30" aria-hidden="true"><CarIcon width={56} height={56} strokeWidth={1.2} /></div>
                    )}
                    <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/3 bg-linear-to-t from-black/35 to-transparent" />
                    {/* The 7 MOTORS frame is drawn in the photo's top-left corner (either language), so the chips stay on the physical right. */}
                    <div className="absolute right-3 top-3 flex flex-col items-end gap-1.5">
                      <span className="rounded-full bg-brand-ink px-3 py-1 text-sm font-bold text-brand-bone shadow">{l.year}</span>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <h3 className="text-lg font-bold leading-snug text-brand-ink">{title}</h3>
                    {conditions.length > 0 ? (
                      <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t('condition')}>
                        {conditions.map((text) => (
                          <li key={text} className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${isFactory ? 'bg-brand-lime text-brand-ink' : 'bg-slate-100 text-brand-ink'}`}>{text}</li>
                        ))}
                      </ul>
                    ) : null}
                    <InspectionBadge available={Boolean(l.inspectionReportUrl)} className="mt-2 self-start" />
                    <p className="mt-2 text-2xl text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>
                      <PriceText value={formatPrice(l.price, locale)} />
                    </p>
                    <ul className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-4 text-sm text-slate-700">
                      {specs.map(({ icon: Icon, text, title: hint }) => (
                        <li key={text} title={hint} className="flex flex-col items-center gap-1.5 text-center">
                          <Icon width={20} height={20} className="text-brand-ink" />
                          <span className="leading-tight">{text}</span>
                        </li>
                      ))}
                    </ul>
                    <span className="mt-5 inline-flex items-center justify-center gap-2 rounded-lg bg-brand-ink px-4 py-2.5 text-center text-base font-semibold text-brand-bone transition group-hover:bg-brand-lime group-hover:text-brand-ink">
                      {t('carsViewDetails')}
                      <ArrowIcon width={16} height={16} />
                    </span>
                    {/* Room for the interest button, which sits outside the link (a button cannot live inside a link). */}
                    <span className="mt-3 block h-11" aria-hidden="true" />
                  </div>
                </Link>
                {/* Outside the card link (a button cannot live in a link); it sits on the photo, below the year badge. */}
                <CompareCarButton listingId={l.id} className="absolute right-3 top-14 z-10" />
                <div className="absolute inset-x-5 bottom-5 flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <CarInterest listingId={l.id} carName={`${title} ${l.year}`} priceText={formatPrice(l.price, locale)} compact />
                  </div>
                  <ShareListing listingId={l.id} carName={`${title} ${l.year}`} priceText={formatPrice(l.price, locale)} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {result && !result.failed && result.totalPages > 1 ? (
        <nav aria-label={t('mkPageLabel')} className="mt-8 flex items-center justify-between gap-3">
          <Button variant="outline" disabled={page <= 1 || loading} onClick={() => goTo(page - 1)}>{t('apPrev')}</Button>
          <span className="text-sm font-bold text-brand-ink">{t('apPageOf').replace('{a}', String(page)).replace('{b}', String(result.totalPages))}</span>
          <Button variant="outline" disabled={page >= result.totalPages || loading} onClick={() => goTo(page + 1)}>{t('apNext')}</Button>
        </nav>
      ) : null}
    </div>
  );
}
