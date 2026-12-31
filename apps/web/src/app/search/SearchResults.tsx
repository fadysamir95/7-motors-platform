'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { apiGet, apiPost } from '@/lib/api';
import { addToCartWithPreview } from '@/lib/cart';
import { partName } from '@/lib/part-name';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import { Badge, Skeleton } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import CarLoader from '@/components/ui/CarLoader';
import HoverGallery from '@/components/HoverGallery';
import CountryOrigin from '@/components/CountryOrigin';
import PriceTag from '@/components/PriceTag';
import FitBadge from '@/components/FitBadge';
import FavoriteButton from '@/components/FavoriteButton';
import CompareButton from '@/components/CompareButton';
import AskWhatsApp from '@/components/AskWhatsApp';
import PartsRequestDialog from '@/components/PartsRequestDialog';
import { useMyCar } from '@/lib/my-car';
import type { PartProduct } from '@/components/PartDetails';
import { CartIcon, CloseIcon, PartsIcon, SearchIcon } from '@/components/ui/Icons';

const PAGE_SIZE = 24;
type Result = { key: string; page: number; items: PartProduct[]; total: number; failed: boolean };

/** Parts matching ?q=, from the same API search the vehicle pages use (name, code, OEM number, brand, compatible vehicle). */
export default function SearchResults() {
  const { t } = useLocale();
  const router = useRouter();
  const q = (useSearchParams().get('q') ?? '').trim().slice(0, 100);
  const [draft, setDraft] = useState(q);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [prevQ, setPrevQ] = useState(q);
  const car = useMyCar();
  const [onlyMine, setOnlyMine] = useState(false);
  const filterByCar = onlyMine && car !== null;

  // A new search starts again from the first page (state adjusted while rendering, not in an effect).
  if (prevQ !== q) {
    setPrevQ(q);
    setDraft(q);
    setPage(1);
  }

  const key = `${q}|${attempt}|${filterByCar ? `${car?.modelId}|${car?.variantId ?? ''}|${car?.year ?? ''}` : ''}`;
  useEffect(() => {
    if (!q) return;
    let alive = true;
    const qs = new URLSearchParams({ search: q, limit: String(PAGE_SIZE), page: String(page) });
    if (filterByCar && car) {
      qs.set('modelId', car.modelId);
      if (car.variantId) qs.set('variantId', car.variantId);
      if (car.year) qs.set('year', String(car.year));
    }
    apiGet(`/products?${qs.toString()}`)
      .then((d) => {
        if (!alive) return;
        const items: PartProduct[] = d.items ?? [];
        setResult((prev) => ({ key, page, items: page > 1 && prev?.key === key ? [...prev.items, ...items] : items, total: d.total ?? items.length, failed: false }));
      })
      .catch(() => alive && setResult({ key, page, items: [], total: 0, failed: true }));
    return () => {
      alive = false;
    };
  }, [q, page, key, filterByCar, car]);

  const loadingFirst = Boolean(q) && result?.key !== key;
  const loadingMore = !loadingFirst && result !== null && result.page !== page;
  const items = loadingFirst ? [] : result?.items ?? [];
  const total = loadingFirst ? 0 : result?.total ?? 0;

  // A search that showed nothing is counted for the team (words and saved car only), once per search on this visit.
  const reported = useRef(new Set<string>());
  const nothing = Boolean(q) && !loadingFirst && result?.failed === false && items.length === 0;
  useEffect(() => {
    if (!nothing || reported.current.has(key)) return;
    reported.current.add(key);
    apiPost('/products/search-misses', {
      q,
      ...(car ? { modelId: car.modelId } : {}),
      ...(car?.variantId ? { variantId: car.variantId } : {}),
      ...(car?.year ? { year: car.year } : {}),
      filtered: filterByCar,
    }).catch(() => undefined); // Counting must never get in the shopper's way.
  }, [nothing, key, q, car, filterByCar]);
  const [requestOpen, setRequestOpen] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next = draft.trim();
    if (next) router.push(`/search?q=${encodeURIComponent(next)}`);
  };

  const add = async (p: PartProduct) => {
    if (adding) return;
    setAdding(p.id);
    try {
      await addToCartWithPreview(p, 1);
    } catch {
      showToast({ message: t('partsAddFailed'), tone: 'error' });
    }
    setAdding(null);
  };

  return (
    <div className="container-xl py-8 md:py-12">
      <form onSubmit={submit} role="search" className="flex max-w-2xl gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon width={20} height={20} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            suppressHydrationWarning
            type="search"
            aria-label={t('hsLabel')}
            value={draft}
            maxLength={100}
            placeholder={t('hsPlaceholder')}
            onChange={(e) => setDraft(e.target.value)}
            className="h-12 w-full rounded-xl border-2 border-border bg-background ps-10 pe-10 text-base text-brand-ink outline-none transition focus:border-brand-ink [&::-webkit-search-cancel-button]:hidden"
          />
          {draft ? (
            <button type="button" onClick={() => setDraft('')} aria-label={t('hsClear')} className="absolute end-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-brand-ink/10 hover:text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink">
              <CloseIcon width={16} height={16} />
            </button>
          ) : null}
        </div>
        <button type="submit" className="h-12 shrink-0 rounded-xl bg-brand-lime px-5 font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
          {t('hsSubmit')}
        </button>
      </form>

      {q && car ? (
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-brand-ink">
          <input type="checkbox" checked={onlyMine} onChange={(e) => { setOnlyMine(e.target.checked); setPage(1); }} className="h-4 w-4" />
          {t('mcOnlyMine')}
        </label>
      ) : null}

      {!q ? (
        <p className="mt-8 text-muted">{t('hsEmptyHint')}</p>
      ) : loadingFirst ? (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => <li key={i}><Skeleton className="aspect-[3/4] w-full rounded-2xl" /></li>)}
        </ul>
      ) : result?.failed ? (
        <div role="alert" className="mt-8 rounded-2xl border border-border bg-card p-6 text-center">
          <p className="font-semibold text-brand-ink">{t('hsFailed')}</p>
          <Button className="mt-4" onClick={() => { setResult(null); setAttempt((n) => n + 1); }}>{t('hsRetry')}</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-lg font-extrabold text-brand-ink">{t('hsNoResults').replace('{q}', q)}</p>
          <p className="mt-2 text-muted">{t('hsNoResultsHint')}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Button onClick={() => setRequestOpen(true)}>{t('hsRequestPart')}</Button>
            <Link href="/vehicles" className="inline-flex items-center rounded-lg bg-brand-ink px-5 py-2.5 font-bold text-brand-bone">{t('hsBrowse')}</Link>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-6 text-sm font-semibold text-muted" aria-live="polite">{t('hsResults').replace('{n}', String(total)).replace('{q}', q)}</p>
          <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
            {items.map((p) => {
              const photos = (p.images ?? []).map((i) => i.url).filter(Boolean);
              const name = partName(p.translations, p.sku);
              const inStock = (p.inventory?.stock ?? 0) - (p.inventory?.reserved ?? 0) > 0;
              return (
                <li key={p.id} className="flex">
                  <article className="group relative flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                    <Link href={`/parts/${p.id}`} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                      <div className="relative aspect-square bg-slate-100">
                        {photos.length ? (
                          <HoverGallery urls={photos} alt={name} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" className="object-cover" />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-slate-400" role="img" aria-label={t('partsNoImage')}><PartsIcon width={44} height={44} strokeWidth={1.3} /></div>
                        )}
                        <span className="absolute start-3 top-3"><Badge tone={inStock ? 'green' : 'red'}>{inStock ? t('available') : t('outOfStock')}</Badge></span>
                      </div>
                      <h2 className="line-clamp-2 min-h-[2.75rem] px-4 pt-4 text-base font-bold leading-snug text-brand-ink">{name}</h2>
                    </Link>
                    <FavoriteButton productId={p.id} className="absolute end-3 top-3" />
                    <CompareButton productId={p.id} className="absolute end-3 top-14" />
                    <div className="flex flex-1 flex-col px-4 pb-4">
                      <CountryOrigin value={p.countryOfOrigin} className="mt-2 self-start" />
                      <FitBadge compatibility={p.compatibility} className="mt-2" />
                      {p.partCode ? <p className="mt-2 text-sm text-muted">{t('partsCode')}: <span className="font-semibold text-slate-700" dir="ltr">{p.partCode}</span></p> : null}
                      <p className="mt-3 text-xl text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}><PriceTag product={p} /></p>
                      <Button className="mt-3 w-full whitespace-nowrap px-3" disabled={!inStock || adding === p.id} aria-busy={adding === p.id} onClick={() => void add(p)}>
                        {adding === p.id ? <><CarLoader size="xs" tone="ink" className="[&>svg]:w-9" />{t('cartAdding')}</> : <><CartIcon width={18} height={18} />{t('addToCart')}</>}
                      </Button>
                      <AskWhatsApp product={p} inStock={inStock} compact className="mt-2 w-full" />
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
          {items.length < total ? (
            <div className="mt-8 text-center">
              <Button variant="secondary" disabled={loadingMore} onClick={() => setPage((n) => n + 1)}>{loadingMore ? t('cartAdding') : t('hsMore')}</Button>
            </div>
          ) : null}
        </>
      )}
      {requestOpen ? <PartsRequestDialog models={[]} defaultModelId={car?.modelId} defaultPartName={q} onClose={() => setRequestOpen(false)} /> : null}
    </div>
  );
}
