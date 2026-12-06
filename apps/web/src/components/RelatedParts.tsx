'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { addToCartWithPreview } from '@/lib/cart';
import { partName } from '@/lib/part-name';
import { showToast } from '@/lib/toast';
import PhotoImage from '@/components/PhotoImage';
import { useLocale } from '@/components/LocaleProvider';
import { Button } from '@/components/ui/Button';
import PriceTag from '@/components/PriceTag';
import FitBadge from '@/components/FitBadge';
import FavoriteButton from '@/components/FavoriteButton';
import { CartIcon, CheckIcon, PartsIcon } from '@/components/ui/Icons';
import type { PartProduct } from '@/components/PartDetails';

/**
 * "Parts you may also need": what other customers bought together with these parts (or, failing that, parts for the same
 * vehicles from other categories). `ids` is the part being viewed, or everything in the cart. Renders nothing while
 * loading, when there is nothing to suggest, or if the request fails: it must never get in the way of the page.
 */
export default function RelatedParts({ ids }: { ids: string[] }) {
  const { t } = useLocale();
  const key = [...ids].sort().slice(0, 10).join(',');
  const [found, setFound] = useState<{ key: string; items: PartProduct[] } | null>(null);
  const [state, setState] = useState<Record<string, 'adding' | 'added'>>({});

  useEffect(() => {
    if (!key) return;
    let alive = true;
    apiGet<PartProduct[]>(`/products/related?ids=${key}&limit=4`)
      .then((items) => alive && setFound({ key, items: Array.isArray(items) ? items : [] }))
      .catch(() => alive && setFound({ key, items: [] }));
    return () => {
      alive = false;
    };
  }, [key]);

  const items = found?.key === key ? found.items : [];
  if (items.length === 0) return null;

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
    <section aria-labelledby="related-title" className="mt-10">
      <h2 id="related-title" className="text-xl font-extrabold text-brand-ink">{t('rlTitle')}</h2>
      <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {items.map((p) => {
          const name = partName(p.translations, p.sku);
          const image = p.images?.[0]?.url;
          const done = state[p.id] === 'added';
          return (
            <li key={p.id} className="relative flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <Link href={`/parts/${p.id}`} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                <div className="relative aspect-[4/3] bg-slate-100">
                  {image ? (
                    <PhotoImage url={image} alt={name} sizes="(min-width: 768px) 25vw, 50vw" className="object-contain" />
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
