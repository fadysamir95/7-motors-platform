'use client';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { apiGet } from '@/lib/api';
import { addToCartWithPreview } from '@/lib/cart';
import { removeFavorite, useFavorites } from '@/lib/favorites';
import { partName } from '@/lib/part-name';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import PriceTag from '@/components/PriceTag';
import FitBadge from '@/components/FitBadge';
import NotifyMe from '@/components/NotifyMe';
import FavoriteButton from '@/components/FavoriteButton';
import CompareButton from '@/components/CompareButton';
import { Button } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Feedback';
import { CartIcon, CheckIcon, PartsIcon } from '@/components/ui/Icons';
import type { PartProduct } from '@/components/PartDetails';

const noop = () => () => {};

/** The parts the shopper saved with the heart. The list is in this browser; the API only supplies the part details. */
export default function FavoritesPage() {
  const { t } = useLocale();
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const ids = useFavorites();
  const key = ids.join(',');
  const [found, setFound] = useState<{ key: string; items: PartProduct[] } | { key: string; failed: true } | null>(null);
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<Record<string, 'adding' | 'added'>>({});

  useEffect(() => {
    if (!ready || !key) return;
    let alive = true;
    apiGet<PartProduct[]>(`/products/by-ids?ids=${key}`)
      .then((items) => alive && setFound({ key, items: Array.isArray(items) ? items : [] }))
      .catch(() => alive && setFound({ key, failed: true }));
    return () => {
      alive = false;
    };
    // Removing a heart changes `key` too, but the page filters locally; refetching on every change is cheap and keeps order right.
  }, [ready, key, retry]);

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

  // A part that is no longer on sale (hidden or deleted) is dropped from the saved list once we know it is gone.
  useEffect(() => {
    if (found && found.key === key && 'items' in found) {
      const known = new Set(found.items.map((p) => p.id));
      for (const id of ids) if (!known.has(id)) removeFavorite(id);
    }
  }, [found, key, ids]);

  const current = found?.key === key ? found : null;
  const items = current && 'items' in current ? current.items.filter((p) => ids.includes(p.id)) : [];
  const failed = !!current && 'failed' in current;
  const loading = !ready || (ids.length > 0 && !current);

  return (
    <div className="container-xl py-8">
      <h1 className="text-2xl font-extrabold text-brand-ink md:text-3xl">{t('favTitle')}</h1>
      {ready && ids.length > 0 ? <p className="mt-1 text-sm text-muted">{t('favNote')}</p> : null}

      {loading ? (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <li key={i}><Skeleton className="aspect-[4/5] rounded-2xl" /></li>
          ))}
        </ul>
      ) : failed ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 text-center" role="alert">
          <p className="font-bold text-brand-ink">{t('favError')}</p>
          <Button className="mt-3" onClick={() => { setFound(null); setRetry((n) => n + 1); }}>{t('partsRetry')}</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-lg font-bold text-brand-ink">{t('favEmptyTitle')}</p>
          <p className="mt-1 text-sm text-muted">{t('favEmptyBody')}</p>
          <Link href="/vehicles" className="mt-4 inline-block"><Button>{t('favBrowse')}</Button></Link>
        </div>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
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
                    {inStock ? (
                      <Button className={`mt-3 w-full whitespace-nowrap px-3 ${done ? 'bg-brand-ink text-brand-bone hover:bg-brand-ink' : ''}`} disabled={state[p.id] === 'adding'} aria-busy={state[p.id] === 'adding'} onClick={() => void add(p)}>
                        {done ? (<><CheckIcon width={16} height={16} className="text-brand-lime" />{t('cartAddedShort')}</>) : (<><CartIcon width={18} height={18} />{t('addToCart')}</>)}
                      </Button>
                    ) : (
                      <div className="mt-3"><NotifyMe productId={p.id} /></div>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
