'use client';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { addToCartWithPreview } from '@/lib/cart';
import { showToast } from '@/lib/toast';
import HoverGallery from '@/components/HoverGallery';
import CountryOrigin from '@/components/CountryOrigin';
import PriceTag from '@/components/PriceTag';
import EnglishName from '@/components/EnglishName';
import FitBadge from '@/components/FitBadge';
import FavoriteButton from '@/components/FavoriteButton';
import CompareButton from '@/components/CompareButton';
import AskWhatsApp from '@/components/AskWhatsApp';
import { partName } from '@/lib/part-name';
import { useLocale } from '@/components/LocaleProvider';
import { Badge, Skeleton } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import VehicleImage from '@/components/VehicleImage';
import VehicleGallery from '@/components/VehicleGallery';
import YearRange from '@/components/YearRange';
import PartsRequestDialog from '@/components/PartsRequestDialog';
import PartDetailsDialog, { type PartProduct } from '@/components/PartDetailsDialog';
import { CartIcon, CheckIcon, CloseIcon, PartsIcon, SearchIcon } from '@/components/ui/Icons';
import CarLoader from '@/components/ui/CarLoader';

/** `soldUnits` is only present when the list is ordered by most requested. */
type Product = PartProduct & { soldUnits?: number };
type VehicleModel = {
  id: string;
  slug: string;
  name: string;
  imageUrl?: string | null;
  /** Production years of this version (yearTo empty = still produced). */
  yearFrom?: number | null;
  yearTo?: number | null;
  /** The version's photos, primary first: front, rear, side, interior, dashboard. */
  images?: { url: string }[];
  parent?: { id: string; name: string; slug: string } | null;
  /** Active subcategories (Megane > Megane 3). When there are any, the shopper picks one before seeing parts. */
  children?: { id: string; slug: string; name: string; imageUrl?: string | null; yearFrom?: number | null; yearTo?: number | null }[];
  /** Engine capacities of this version; the years come from the variant's generation row and may be missing. */
  variants?: { id: string; engineType?: { name: string } | null; generation?: { startYear: number; endYear: number | null } | null }[];
};
type Facets = {
  total: number;
  categories: { id: string; slug: string; count: number; translations: { locale: string; name: string }[] }[];
  brands: { name: string; count: number }[];
};
type SortKey = 'popular' | 'new' | 'priceAsc' | 'priceDesc';
const SORTS: Record<SortKey, { sortBy: 'popular' | 'createdAt' | 'price'; sortOrder: 'asc' | 'desc'; label: string }> = {
  popular: { sortBy: 'popular', sortOrder: 'desc', label: 'vfSortPopular' },
  new: { sortBy: 'createdAt', sortOrder: 'desc', label: 'vfSortNew' },
  priceAsc: { sortBy: 'price', sortOrder: 'asc', label: 'vfSortPriceAsc' },
  priceDesc: { sortBy: 'price', sortOrder: 'desc', label: 'vfSortPriceDesc' },
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Result = { filterKey: string; page: number; items: Product[]; total: number; failed: boolean };

const PAGE_SIZE = 24;
const FIRST_YEAR = 2010;
const SEARCH_DELAY_MS = 350;

/** Spare parts for the chosen vehicle. All compatible parts show straight away; the year only narrows them. */
export default function VehiclePartsPage() {
  const params = useParams();
  const id = params?.id as string;
  const { t, locale } = useLocale();
  const query = useSearchParams();

  const [model, setModel] = useState<VehicleModel | null>(null);
  const [modelSettled, setModelSettled] = useState(false); // parts are only asked for once we know the model has no subcategories
  const [year, setYear] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [cartState, setCartState] = useState<Record<string, 'adding' | 'added'>>({});
  const [requestOpen, setRequestOpen] = useState(false);
  const [openPart, setOpenPart] = useState<Product | null>(null);

  const [engineId, setEngineId] = useState('');
  // The filters live in the address (?category=&brand=&available=1&sort=) so a page can be shared and Back keeps them.
  const [categoryId, setCategoryId] = useState(() => (UUID_RE.test(query.get('category') ?? '') ? (query.get('category') as string) : ''));
  const [brand, setBrand] = useState(() => (query.get('brand') ?? '').slice(0, 60));
  const [onlyAvailable, setOnlyAvailable] = useState(() => query.get('available') === '1');
  const [sort, setSort] = useState<SortKey>(() => ((query.get('sort') ?? '') in SORTS ? (query.get('sort') as SortKey) : 'popular'));
  const [facets, setFacets] = useState<{ key: string; data: Facets | null } | null>(null);
  const engines = (model?.variants ?? []).filter((v) => v.engineType);
  const engine = engines.find((v) => v.id === engineId);
  // Every engine is a card to pick before any part is shown (Megane IV, Captur); years show only when the engine has them.
  const engineCards = engines;

  // The year list narrows to the chosen engine's production years (an engine without years leaves it whole).
  const engineFrom = engine?.generation?.startYear ?? null;
  const engineTo = engine?.generation?.endYear ?? null;
  const currentYear = new Date().getFullYear();
  const firstYear = engineFrom ?? FIRST_YEAR;
  const lastYear = engineFrom === null ? currentYear : Math.min(engineTo ?? currentYear, currentYear);
  const years = Array.from({ length: Math.max(0, lastYear - firstYear + 1) }, (_, i) => lastYear - i);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    apiGet(`/vehicles/${id}`)
      .then((m) => alive && setModel(m))
      .catch(() => alive && setModel(null))
      .finally(() => alive && setModelSettled(true));
    return () => {
      alive = false;
    };
  }, [id]);

  const hasChildren = (model?.children?.length ?? 0) > 0;
  const pickEngine = !hasChildren && engineCards.length > 0 && !engine; // parts wait until an engine card is chosen
  const picking = hasChildren || pickEngine;

  // The search box updates instantly; the request only fires once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const filterKey = `${id}|${engineId}|${year}|${search}|${categoryId}|${brand}|${onlyAvailable}|${sort}|${attempt}`;
  const facetsKey = `${id}|${engineId}|${year}`;

  useEffect(() => {
    if (!id || !modelSettled || picking) return;
    let alive = true;
    const qs = new URLSearchParams({ modelId: id });
    if (engineId) qs.set('variantId', engineId);
    if (year) qs.set('year', year);
    apiGet<Facets>(`/products/facets?${qs.toString()}`)
      .then((data) => alive && setFacets({ key: facetsKey, data }))
      .catch(() => alive && setFacets({ key: facetsKey, data: null })); // filters are an extra: the list works without them
    return () => {
      alive = false;
    };
  }, [id, engineId, year, facetsKey, modelSettled, picking]);

  useEffect(() => {
    const next = new URLSearchParams(window.location.search);
    const put = (k: string, v: string) => (v ? next.set(k, v) : next.delete(k));
    put('category', categoryId);
    put('brand', brand);
    put('available', onlyAvailable ? '1' : '');
    put('sort', sort === 'popular' ? '' : sort);
    const qs = next.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [categoryId, brand, onlyAvailable, sort]);

  useEffect(() => {
    if (!id || !modelSettled || picking) return;
    let cancelled = false;
    const qs = new URLSearchParams({ modelId: id, limit: String(PAGE_SIZE), page: String(page) });
    if (engine) qs.set('variantId', engineId);
    if (year) qs.set('year', year);
    if (search) qs.set('search', search);
    if (categoryId) qs.set('categoryId', categoryId);
    if (brand) qs.set('brand', brand);
    if (onlyAvailable) qs.set('available', 'true');
    qs.set('sortBy', SORTS[sort].sortBy);
    qs.set('sortOrder', SORTS[sort].sortOrder);
    apiGet(`/products?${qs.toString()}`)
      .then((d) => {
        if (cancelled) return;
        const items: Product[] = d.items || [];
        setResult((prev) => ({
          filterKey,
          page,
          items: page > 1 && prev?.filterKey === filterKey ? [...prev.items, ...items] : items,
          total: d.total ?? items.length,
          failed: false,
        }));
      })
      .catch(() => {
        if (!cancelled) setResult({ filterKey, page, items: [], total: 0, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [id, engine, engineId, year, search, categoryId, brand, onlyAvailable, sort, page, attempt, filterKey, modelSettled, picking]);

  const loadingFirst = result?.filterKey !== filterKey && !picking;
  const loadingMore = !loadingFirst && result !== null && result.page !== page;
  const items = loadingFirst ? [] : result?.items ?? [];
  const total = loadingFirst ? 0 : result?.total ?? 0;
  const filtered = Boolean(year || search || categoryId || brand || onlyAvailable || sort !== 'popular');
  const facetData = facets?.key === facetsKey ? facets.data : null;
  const categoryLabel = (c: Facets['categories'][number]) => c.translations.find((x) => x.locale === locale)?.name ?? c.translations[0]?.name ?? c.slug;
  const chooseCategory = (v: string) => {
    setCategoryId(v);
    setPage(1);
  };

  const productName = (p: Product) => partName(p.translations, p.sku);

  const clearCartState = (id: string) =>
    setCartState((s) => Object.fromEntries(Object.entries(s).filter(([key]) => key !== id)));

  const addToCart = async (p: Product, quantity = 1) => {
    if (cartState[p.id] === 'adding') return;
    setCartState((s) => ({ ...s, [p.id]: 'adding' }));
    try {
      await addToCartWithPreview(p, quantity);
      setCartState((s) => ({ ...s, [p.id]: 'added' }));
      setTimeout(() => clearCartState(p.id), 2200);
    } catch {
      clearCartState(p.id);
      showToast({ message: t('partsAddFailed'), tone: 'error' });
    }
  };

  const resetFilters = () => {
    setYear('');
    setSearchInput('');
    setSearch('');
    setCategoryId('');
    setBrand('');
    setOnlyAvailable(false);
    setSort('popular');
    setPage(1);
  };

  const countLabel = total === 1 ? t('partsCountOne') : t('partsCount').replace('{n}', String(total));
  const vehicleName = model?.name ?? '';

  return (
    <div>
      <section aria-labelledby="parts-title" className="bg-brand-ink text-brand-bone">
        <div className="container-xl py-6 md:py-8">
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-4">
              {model ? (
                <VehicleImage slug={model.slug} imageUrl={model.imageUrl} name={model.name} sizes="128px" className="h-16 w-24 shrink-0 rounded-xl md:h-20 md:w-32" />
              ) : (
                <Skeleton className="h-16 w-24 shrink-0 rounded-xl md:h-20 md:w-32" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-brand-lime">{t('partsEyebrow')}</p>
                <h1 id="parts-title" className="font-display truncate text-2xl font-extrabold md:text-3xl">{vehicleName || '…'}</h1>
                <YearRange from={model?.yearFrom} to={model?.yearTo} className="text-sm font-bold text-brand-bone/80" />
                <Link
                  href={model?.parent ? `/vehicles/${model.parent.id}` : '/vehicles'}
                  className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-bone/80 underline underline-offset-4 transition hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime"
                >
                  {model?.parent ? t('vehChangeVersion') : t('partsChange')}
                </Link>
              </div>
            </div>

            {picking ? null : <div className="flex w-full flex-col gap-3 sm:flex-row md:w-auto">
              <div role="search" className="relative sm:w-72">
                <label htmlFor="parts-search" className="sr-only">{t('partsSearchLabel')}</label>
                <SearchIcon width={20} height={20} className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-brand-ink/60" />
                <input suppressHydrationWarning
                  id="parts-search"
                  type="search"
                  autoComplete="off"
                  enterKeyHint="search"
                  className="h-12 w-full rounded-xl border border-transparent bg-brand-bone ps-12 pe-11 text-base text-brand-ink placeholder:text-brand-ink/50 [&::-webkit-search-cancel-button]:hidden focus:outline-none focus:ring-2 focus:ring-brand-lime"
                  placeholder={t('partsSearchPlaceholder')}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
                {searchInput ? (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label={t('vehClear')}
                    className="absolute end-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-brand-ink/70 transition hover:bg-brand-ink/10 hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
                  >
                    <CloseIcon width={18} height={18} />
                  </button>
                ) : null}
              </div>
              <div>
                <label htmlFor="parts-year" className="sr-only">{t('partsYearLabel')}</label>
                <select suppressHydrationWarning
                  id="parts-year"
                  value={year}
                  onChange={(e) => {
                    setYear(e.target.value);
                    setPage(1);
                  }}
                  className="h-12 w-full rounded-xl border border-transparent bg-brand-bone px-4 text-base font-semibold text-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime sm:w-44"
                >
                  <option value="">{t('partsAllYears')}</option>
                  {years.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            </div>}
          </div>
        </div>
      </section>

      <div className="container-xl py-8 md:py-10">
        {hasChildren && model ? (
          <section aria-labelledby="version-title">
            <h2 id="version-title" className="text-xl font-extrabold text-brand-ink md:text-2xl">{t('vehPickVersion')}</h2>
            <p className="mt-1 text-muted">{t('vehPickVersionDesc')}</p>
            <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
              {model.children!.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/vehicles/${c.id}`}
                    aria-label={`${t('vehSelect')}: ${c.name}`}
                    className="group relative block aspect-[4/3] overflow-hidden rounded-2xl bg-brand-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
                  >
                    <VehicleImage slug={c.slug} imageUrl={c.imageUrl} name={c.name} sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" tone="dark" className="h-full w-full" imgClassName="transition duration-700 ease-out group-hover:scale-[1.07]" />
                    <div aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-brand-ink/90 via-brand-ink/20 to-transparent" />
                    <span className="absolute inset-x-0 bottom-0 p-3.5 md:p-5">
                      <span className="block text-lg font-extrabold leading-tight text-brand-bone md:text-xl">{c.name}</span>
                      <YearRange from={c.yearFrom} to={c.yearTo} className="mt-1 text-sm font-bold text-brand-lime" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {pickEngine ? (
          <section aria-labelledby="engine-title" className="mb-8">
            <h2 id="engine-title" className="text-xl font-extrabold text-brand-ink md:text-2xl">{t('vehPickEngine')}</h2>
            <p className="mt-1 text-muted">{t('vehPickEngineDesc')}</p>
            <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3 md:gap-5">
              {engineCards.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setEngineId(v.id);
                      setYear('');
                      setPage(1);
                    }}
                    aria-label={`${t('vehSelect')}: ${v.engineType!.name}`}
                    className="flex w-full flex-col items-start rounded-2xl bg-brand-ink p-5 text-start text-brand-bone transition hover:bg-brand-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink md:p-6"
                  >
                    <span className="text-2xl font-extrabold leading-tight" dir="ltr">{v.engineType!.name}</span>
                    {v.generation ? <YearRange from={v.generation.startYear} to={v.generation.endYear} className="mt-1 text-sm font-bold text-brand-lime" /> : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {engine ? (
          <div className="mb-6 flex flex-wrap items-center gap-3">
            <Badge>{engine.engineType!.name}</Badge>
            <button type="button" onClick={() => { setEngineId(''); setYear(''); setPage(1); }} className="text-sm font-semibold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">
              {t('vehChangeEngine')}
            </button>
          </div>
        ) : null}

        {!picking && model && (model.images?.length ?? 0) > 0 ? (
          <div className="mb-8">
            <VehicleGallery images={model.images!} name={model.name} />
          </div>
        ) : null}

        {!picking && facetData && (facetData.categories.length > 0 || facetData.brands.length > 0) ? (
          <section aria-label={t('vfFilters')} className="mb-5">
            {facetData.categories.length > 1 ? (
              <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                {[{ id: '', label: t('vfAllCategories'), count: facetData.total }, ...facetData.categories.map((c) => ({ id: c.id, label: categoryLabel(c), count: c.count }))].map((c) => {
                  const active = categoryId === c.id;
                  return (
                    <li key={c.id || 'all'} className="shrink-0">
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => chooseCategory(c.id)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${active ? 'border-brand-ink bg-brand-ink text-brand-bone' : 'border-border bg-card text-brand-ink hover:border-brand-ink/40'}`}
                      >
                        {c.label}
                        <span className={`text-xs ${active ? 'text-brand-lime' : 'text-muted'}`} dir="ltr">{c.count}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-3">
              {facetData.brands.length > 1 ? (
                <div>
                  <label htmlFor="vf-brand" className="sr-only">{t('vfBrand')}</label>
                  <select
                    id="vf-brand"
                    value={brand}
                    onChange={(e) => {
                      setBrand(e.target.value);
                      setPage(1);
                    }}
                    className="h-10 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
                  >
                    <option value="">{t('vfAllBrands')}</option>
                    {facetData.brands.map((b) => <option key={b.name} value={b.name}>{b.name} ({b.count})</option>)}
                  </select>
                </div>
              ) : null}
              <div>
                <label htmlFor="vf-sort" className="sr-only">{t('vfSort')}</label>
                <select
                  id="vf-sort"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as SortKey);
                    setPage(1);
                  }}
                  className="h-10 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
                >
                  {(Object.keys(SORTS) as SortKey[]).map((k) => <option key={k} value={k}>{t(SORTS[k].label as Parameters<typeof t>[0])}</option>)}
                </select>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-brand-ink">
                <input
                  type="checkbox"
                  checked={onlyAvailable}
                  onChange={(e) => {
                    setOnlyAvailable(e.target.checked);
                    setPage(1);
                  }}
                  className="h-4 w-4 accent-brand-ink"
                />
                {t('vfOnlyAvailable')}
              </label>
              {filtered ? (
                <button type="button" onClick={resetFilters} className="text-sm font-semibold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">
                  {t('partsReset')}
                </button>
              ) : null}
            </div>
          </section>
        ) : null}

        {!loadingFirst && !result?.failed && items.length > 0 ? (
          <p className="mb-4 text-sm text-muted" aria-live="polite">{countLabel}</p>
        ) : null}

        {loadingFirst ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 lg:grid-cols-4" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="aspect-[4/5] rounded-2xl" />)}
          </div>
        ) : null}

        {!loadingFirst && result?.failed ? (
          <Notice icon={<PartsIcon width={26} height={26} />} title={t('partsErrorTitle')} role="alert">
            <Button onClick={() => setAttempt((n) => n + 1)}>{t('partsRetry')}</Button>
          </Notice>
        ) : null}

        {!picking && !loadingFirst && !result?.failed && items.length === 0 ? (
          <Notice icon={<PartsIcon width={26} height={26} />} title={t('partsEmptyTitle')} desc={t('partsEmptyDesc')}>
            <div className="flex flex-wrap justify-center gap-3">
              {filtered ? <Button variant="secondary" onClick={resetFilters}>{t('partsReset')}</Button> : null}
              <Button onClick={() => setRequestOpen(true)}>{t('partsMissingCta')}</Button>
            </div>
          </Notice>
        ) : null}

        {!loadingFirst && items.length > 0 ? (
          <>
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
              {items.map((p, index) => {
                // "Most requested" marks the first three parts of the first page that really sold, and only in that order.
                const topSeller = sort === 'popular' && page === 1 && index < 3 && (p.soldUnits ?? 0) > 0;
                const stock = Math.max(0, (p.inventory?.stock ?? 0) - (p.inventory?.reserved ?? 0));
                const inStock = stock > 0;
                const photos = (p.images ?? []).map((i) => i.url).filter(Boolean);
                const photo = photos[0];
                const state = cartState[p.id];
                return (
                  <li key={p.id} className="flex">
                    <article
                      onClick={() => setOpenPart(p)}
                      className="group flex w-full cursor-pointer flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-ink/30 hover:shadow-[0_14px_30px_-16px_rgb(30_31_28/0.35)]"
                    >
                      <div className="relative aspect-square bg-slate-100">
                        {photo ? (
                          <HoverGallery urls={photos} alt={productName(p)} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" className="object-cover transition duration-500 group-hover:scale-[1.04]" />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-slate-400" role="img" aria-label={t('partsNoImage')}>
                            <PartsIcon width={44} height={44} strokeWidth={1.3} />
                          </div>
                        )}
                        <span className="absolute start-3 top-3 flex flex-col items-start gap-1.5">
                          <Badge tone={inStock ? 'green' : 'red'}>{inStock ? t('available') : t('outOfStock')}</Badge>
                          {topSeller ? <Badge tone="orange">{t('vfTopSeller')}</Badge> : null}
                        </span>
                        <FavoriteButton productId={p.id} className="absolute end-3 top-3" />
                        <CompareButton productId={p.id} className="absolute end-3 top-14" />
                      </div>
                      <div className="flex flex-1 flex-col p-4">
                        <h2 className="min-h-[2.75rem] text-base font-bold leading-snug text-brand-ink">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setOpenPart(p); }}
                            aria-haspopup="dialog"
                            aria-label={`${t('pdOpenDetails')}: ${productName(p)}`}
                            className="line-clamp-2 w-full text-start underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
                          >
                            {productName(p)}
                          </button>
                        </h2>
                        <EnglishName translations={p.translations} compact />
                        <FitBadge compatibility={p.compatibility} className="mt-2" />
                        <CountryOrigin value={p.countryOfOrigin} className="mt-2" />
                        <dl className="mt-2 space-y-0.5 text-sm text-muted">
                          {p.partCode ? (
                            <div className="flex gap-1.5">
                              <dt>{t('partsCode')}:</dt>
                              <dd className="font-semibold text-slate-700" dir="ltr">{p.partCode}</dd>
                            </div>
                          ) : null}
                        </dl>
                        <p className="mt-3 text-xl text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>
                          <PriceTag product={p} />
                        </p>
                        <Button
                          className={`mt-3 w-full whitespace-nowrap px-3 ${state === 'added' ? 'bg-brand-ink text-brand-bone hover:bg-brand-ink' : ''}`}
                          disabled={!inStock || state === 'adding'}
                          aria-busy={state === 'adding'}
                          onClick={(e) => { e.stopPropagation(); void addToCart(p); }}
                        >
                          {state === 'adding' ? (
                            <>
                              <CarLoader size="xs" tone="ink" className="[&>svg]:w-9" />
                              {t('cartAdding')}
                            </>
                          ) : state === 'added' ? (
                            <>
                              <CheckIcon width={18} height={18} className="text-brand-lime" />
                              {t('cartAddedShort')}
                            </>
                          ) : (
                            <>
                              <CartIcon width={18} height={18} />
                              {t('addToCart')}
                            </>
                          )}
                        </Button>
                        <AskWhatsApp product={p} inStock={inStock} compact className="mt-2 w-full" />
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>

            {items.length < total ? (
              <div className="mt-8 flex justify-center">
                <Button variant="secondary" size="lg" disabled={loadingMore} onClick={() => setPage((n) => n + 1)}>
                  {t('partsLoadMore')}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}

        {!picking && !loadingFirst && !result?.failed ? (
          <aside aria-labelledby="parts-missing" className="mt-12 flex flex-col gap-4 rounded-3xl border border-border bg-card p-6 md:flex-row md:items-center md:justify-between md:p-8">
            <div>
              <h2 id="parts-missing" className="text-lg font-extrabold text-brand-ink md:text-xl">{t('partsMissingTitle')}</h2>
              <p className="mt-1 text-muted">{t('partsMissingDesc')}</p>
            </div>
            <Button size="lg" className="shrink-0 self-start md:self-auto" onClick={() => setRequestOpen(true)}>{t('partsMissingCta')}</Button>
          </aside>
        ) : null}
      </div>

      {openPart ? (
        <PartDetailsDialog
          product={openPart}
          adding={cartState[openPart.id] === 'adding'}
          added={cartState[openPart.id] === 'added'}
          onAdd={(qty) => void addToCart(openPart, qty)}
          onClose={() => setOpenPart(null)}
        />
      ) : null}

      {requestOpen ? <PartsRequestDialog models={model ? [model] : []} defaultModelId={model?.id} onClose={() => setRequestOpen(false)} /> : null}
    </div>
  );
}

function Notice({
  icon,
  title,
  desc,
  role,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  desc?: string;
  role?: 'alert';
  children?: React.ReactNode;
}) {
  return (
    <div role={role} className="mx-auto flex max-w-xl flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-card px-6 py-12 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-ink text-brand-lime" aria-hidden="true">{icon}</div>
      <h2 className="mt-5 text-lg font-bold text-brand-ink">{title}</h2>
      {desc ? <p className="mt-1 text-muted">{desc}</p> : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </div>
  );
}
