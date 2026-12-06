'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { addToCartWithPreview } from '@/lib/cart';
import { partName } from '@/lib/part-name';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import PriceTag from '@/components/PriceTag';
import FitBadge from '@/components/FitBadge';
import FavoriteButton from '@/components/FavoriteButton';
import CompareButton from '@/components/CompareButton';
import { Button } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Feedback';
import { CartIcon, CheckIcon, PartsIcon } from '@/components/ui/Icons';
import type { PartProduct } from '@/components/PartDetails';

type Sort = 'discount' | 'price';
type Page = { items: PartProduct[]; total: number };
type Loaded = { key: string; page: number; items: PartProduct[]; total: number; failed: boolean };
const LIMIT = 24;

/** Every part on sale in one place. The server decides what counts as an offer and the discount order. */
export default function OffersPage() {
  const { t } = useLocale();
  const [sort, setSort] = useState<Sort>('discount');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<Loaded | null>(null);
  const [state, setState] = useState<Record<string, 'adding' | 'added'>>({});
  const key = `${sort}|${attempt}`;

  useEffect(() => {
    let alive = true;
    apiGet<Page>(`/products/offers?sort=${sort}&page=${page}&limit=${LIMIT}`)
      .then((d) => {
        if (!alive) return;
        const items = Array.isArray(d?.items) ? d.items : [];
        setData((prev) => ({ key, page, items: page > 1 && prev?.key === key ? [...prev.items, ...items] : items, total: d?.total ?? items.length, failed: false }));
      })
      .catch(() => alive && setData({ key, page, items: [], total: 0, failed: true }));
    return () => {
      alive = false;
    };
  }, [sort, page, key]);

  const loadingFirst = data?.key !== key;
  const loadingMore = !loadingFirst && data !== null && data.page !== page;
  const items = loadingFirst ? [] : data?.items ?? [];
  const total = loadingFirst ? 0 : data?.total ?? 0;
  const failed = !loadingFirst && !!data?.failed;

  const add = async (p: PartProduct) => {
    if (state[p.id] === 'adding') return;
    setState((s) => ({ ...s, [p.id]: 'adding' }));
    try {
      await addToCartWithPreview(p, 1);
      setState((s) => ({ ...s, [p.id]: 'added' }));
    } catch {
      setState((s) => Object.fromEntries(Object.entries(s).filter(([id]) => id !== p.id)));
      showToast({ message: t('partsAddFailed'), tone: 'error' });
    }
  };

  return (
    <div className="container-xl py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-brand-ink md:text-3xl">{t('ofTitle')}</h1>
          <p className="mt-1 text-sm text-muted">{t('ofSub')}</p>
        </div>
        {!loadingFirst && !failed && items.length > 0 ? (
          <div>
            <label htmlFor="of-sort" className="sr-only">{t('vfSort')}</label>
            <select
              id="of-sort"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as Sort);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              <option value="discount">{t('ofSortDiscount')}</option>
              <option value="price">{t('vfSortPriceAsc')}</option>
            </select>
          </div>
        ) : null}
      </div>

      {!loadingFirst && !failed && items.length > 0 ? (
        <p className="mt-4 text-sm text-muted" aria-live="polite">{total === 1 ? t('partsCountOne') : t('partsCount').replace('{n}', String(total))}</p>
      ) : null}

      {loadingFirst ? (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 8 }).map((_, i) => (
            <li key={i}><Skeleton className="aspect-[4/5] rounded-2xl" /></li>
          ))}
        </ul>
      ) : failed ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 text-center" role="alert">
          <p className="font-bold text-brand-ink">{t('partsErrorTitle')}</p>
          <Button className="mt-3" onClick={() => { setData(null); setPage(1); setAttempt((n) => n + 1); }}>{t('partsRetry')}</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-lg font-bold text-brand-ink">{t('ofEmptyTitle')}</p>
          <p className="mt-1 text-sm text-muted">{t('ofEmptyBody')}</p>
          <Link href="/vehicles" className="mt-4 inline-block"><Button>{t('favBrowse')}</Button></Link>
        </div>
      ) : (
        <>
          <ul className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
            {items.map((p) => {
              const name = partName(p.translations, p.sku);
              const image = p.images?.[0]?.url;
              const inStock = (p.inventory?.stock ?? 0) - (p.inventory?.reserved ?? 0) > 0;
              const done = state[p.id] === 'added';
              return (
                <li key={p.id} className="flex">
                  <article className="relative flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
                    <Link href={`/parts/${p.id}`} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                      <div className="relative aspect-square bg-slate-100">
                        {image ? (
                          <PhotoImage url={image} alt={name} sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" className="object-cover" />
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
                      <FitBadge compatibility={p.compatibility} className="mt-2" />
                      <p className="mt-3 text-xl text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}><PriceTag product={p} /></p>
                      <Button className={`mt-3 w-full whitespace-nowrap px-3 ${done ? 'bg-brand-ink text-brand-bone hover:bg-brand-ink' : ''}`} disabled={!inStock || state[p.id] === 'adding'} aria-busy={state[p.id] === 'adding'} onClick={() => void add(p)}>
                        {done ? (<><CheckIcon width={16} height={16} className="text-brand-lime" />{t('cartAddedShort')}</>) : (<><CartIcon width={18} height={18} />{t('addToCart')}</>)}
                      </Button>
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
          {items.length < total ? (
            <div className="mt-8 flex justify-center">
              <Button variant="secondary" size="lg" disabled={loadingMore} onClick={() => setPage((n) => n + 1)}>{t('partsLoadMore')}</Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
