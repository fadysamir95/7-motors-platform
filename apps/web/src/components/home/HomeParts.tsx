'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { addToCartWithPreview } from '@/lib/cart';
import { partName } from '@/lib/part-name';
import { carLabel, openMyCar, useMyCar } from '@/lib/my-car';
import { useNearViewport } from '@/lib/use-near-viewport';
import { clearRecentlyViewed, useRecentlyViewed } from '@/lib/recently-viewed';
import { showToast } from '@/lib/toast';
import PhotoImage from '@/components/PhotoImage';
import { useLocale } from '@/components/LocaleProvider';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Feedback';
import PriceTag from '@/components/PriceTag';
import FitBadge from '@/components/FitBadge';
import FavoriteButton from '@/components/FavoriteButton';
import { CartIcon, CheckIcon, PartsIcon } from '@/components/ui/Icons';
import type { PartProduct } from '@/components/PartDetails';

type Row = { path: string; title: string; subtitle?: string; id: string; exclude?: string[]; action?: React.ReactNode };

/** A horizontally scrolling row of part cards. Renders nothing when empty or if the request fails. */
function PartsRow({ row }: { row: Row }) {
  const { t } = useLocale();
  const [items, setItems] = useState<PartProduct[] | null>(null);
  const [state, setState] = useState<Record<string, 'adding' | 'added'>>({});
  // The request starts when the row is about to be seen, not when the page opens (the rows far down wait).
  const [ref, near] = useNearViewport<HTMLElement>();

  useEffect(() => {
    if (!near) return;
    let alive = true;
    apiGet<PartProduct[] | { items: PartProduct[] }>(row.path)
      .then((d) => alive && setItems(Array.isArray(d) ? d : d.items ?? []))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [row.path, near]);

  const shown = items?.filter((p) => !row.exclude?.includes(p.id));
  if (shown && shown.length === 0) return null;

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
    <section ref={ref} aria-labelledby={`hp-${row.id}`} className="container-xl py-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={`hp-${row.id}`} className="text-2xl font-extrabold text-brand-ink">{row.title}</h2>
        {row.action}
      </div>
      {row.subtitle ? <p className="mt-1 text-sm text-muted" dir="auto">{row.subtitle}</p> : null}
      <ul className="mt-4 flex snap-x gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-4 md:gap-4 md:overflow-visible">
        {shown === undefined
          ? Array.from({ length: 4 }).map((_, i) => (
              <li key={i} className="w-44 shrink-0 md:w-auto"><Skeleton className="aspect-[4/5] rounded-2xl" /></li>
            ))
          : shown.slice(0, 12).map((p) => {
              const name = partName(p.translations, p.sku);
              const image = p.images?.[0]?.url;
              const done = state[p.id] === 'added';
              return (
                <li key={p.id} className="relative flex w-44 shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:w-auto">
                  <Link href={`/parts/${p.id}`} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                    <div className="relative aspect-[4/3] bg-slate-100">
                      {image ? (
                        <PhotoImage url={image} alt={name} sizes="(min-width: 768px) 25vw, 176px" className="object-contain" />
                      ) : (
                        <div className="grid h-full w-full place-items-center text-slate-400" role="img" aria-label={t('partsNoImage')}><PartsIcon width={36} height={36} strokeWidth={1.3} /></div>
                      )}
                    </div>
                    <h3 className="line-clamp-2 min-h-[2.75rem] px-3 pt-3 text-sm font-bold leading-snug text-brand-ink">{name}</h3>
                  </Link>
                  <FavoriteButton productId={p.id} className="absolute end-2 top-2 h-8 w-8" />
                  <div className="mt-auto p-3 pt-2">
                    <FitBadge compatibility={p.compatibility} className="mb-1.5" />
                    <p className="text-lg text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}><PriceTag product={p} /></p>
                    <Button className={`mt-2 w-full whitespace-nowrap px-3 py-2 text-sm ${done ? 'bg-brand-ink text-brand-bone hover:bg-brand-ink' : ''}`} disabled={state[p.id] === 'adding'} aria-busy={state[p.id] === 'adding'} onClick={() => void add(p)}>
                      {done ? (<><CheckIcon width={16} height={16} className="text-brand-lime" />{t('cartAddedShort')}</>) : (<><CartIcon width={16} height={16} />{t('addToCart')}</>)}
                    </Button>
                  </div>
                </li>
              );
            })}
      </ul>
    </section>
  );
}

/** "Parts for your car" when a car is saved; otherwise a strip that invites the shopper to choose one. */
function ForMyCar() {
  const { t } = useLocale();
  const car = useMyCar();
  if (!car) {
    return (
      <section className="container-xl py-4" aria-label={t('hpCarTitle')}>
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-brand-ink">{t('hpCarTitle')}</h2>
            <p className="text-sm text-muted">{t('hpCarPrompt')}</p>
          </div>
          <Button onClick={openMyCar} className="whitespace-nowrap">{t('hpCarChoose')}</Button>
        </div>
      </section>
    );
  }
  const q = new URLSearchParams({ modelId: car.modelId, limit: '8' });
  if (car.variantId) q.set('variantId', car.variantId);
  if (car.year) q.set('year', String(car.year));
  return <PartsRow row={{ id: 'car', path: `/products?${q.toString()}`, title: t('hpCarTitle'), subtitle: carLabel(car), action: (<Link href={`/vehicles/${car.modelId}`} className="text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('hpViewAll')}</Link>) }} />;
}

/**
 * "Viewed recently": the parts whose page this shopper opened, newest first, from this browser only. Hidden when there
 * are none (or when they are all in `exclude`, e.g. already in the cart). The clear link wipes the list.
 */
export function RecentlyViewed({ exclude }: { exclude?: string[] }) {
  const { t } = useLocale();
  const ids = useRecentlyViewed();
  if (ids.length === 0) return null;
  return (
    <PartsRow
      row={{
        id: 'recent',
        path: `/products/by-ids?ids=${ids.join(',')}`,
        title: t('rvTitle'),
        exclude,
        action: (
          <span className="flex items-center text-xs text-muted">
            <button type="button" onClick={clearRecentlyViewed} className="font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('rvClear')}</button>
          </span>
        ),
      }}
    />
  );
}

/** The home page part rows: for my car, best sellers. */
export default function HomeParts() {
  const { t } = useLocale();
  return (
    <>
      <ForMyCar />
      <RecentlyViewed />
      <PartsRow row={{ id: 'best', path: '/products/featured?kind=bestsellers&limit=8', title: t('hpBest') }} />
    </>
  );
}

/** Offers row, placed lower on the home page (after the wholesale banner, before new arrivals). */
export function OffersRow() {
  const { t } = useLocale();
  return (
    <PartsRow
      row={{
        id: 'offers',
        path: '/products/offers?limit=8',
        title: t('ofHomeTitle'),
        action: <Link href="/offers" className="text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('ofViewAll')}</Link>,
      }}
    />
  );
}

/** New arrivals row, placed lower on the home page (after the wholesale banner). */
export function NewArrivals() {
  const { t } = useLocale();
  return <PartsRow row={{ id: 'new', path: '/products/featured?kind=new&limit=8', title: t('hpNew') }} />;
}
