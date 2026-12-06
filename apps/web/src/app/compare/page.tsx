'use client';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { apiGet } from '@/lib/api';
import { addToCartWithPreview } from '@/lib/cart';
import { clearCompare, removeCompare, useCompare } from '@/lib/compare';
import { unitPrice } from '@/lib/pricing';
import { partName } from '@/lib/part-name';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import PriceTag from '@/components/PriceTag';
import FitBadge from '@/components/FitBadge';
import CountryOrigin from '@/components/CountryOrigin';
import { groupCompatibility } from '@/components/CompatibleVehicles';
import { Button } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Feedback';
import { CartIcon, CheckIcon, PartsIcon } from '@/components/ui/Icons';
import type { PartProduct } from '@/components/PartDetails';

const noop = () => () => {};
const SHOWN_VEHICLES = 4;

/** Up to three parts side by side. The list is in this browser; the API only supplies the part details. */
export default function ComparePage() {
  const { t } = useLocale();
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const ids = useCompare();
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
  }, [ready, key, retry]);

  // A part that is no longer on sale is dropped from the list once the API no longer returns it.
  useEffect(() => {
    if (found && found.key === key && 'items' in found) {
      const known = new Set(found.items.map((p) => p.id));
      for (const id of ids) if (!known.has(id)) removeCompare(id);
    }
  }, [found, key, ids]);

  const current = found?.key === key ? found : null;
  const items = current && 'items' in current ? current.items.filter((p) => ids.includes(p.id)) : [];
  const failed = !!current && 'failed' in current;
  const loading = !ready || (ids.length > 0 && !current);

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

  const prices = items.map(unitPrice);
  const lowest = items.length > 1 && prices.filter((x) => x === Math.min(...prices)).length === 1 ? Math.min(...prices) : null;
  const differs = (values: (string | null | undefined)[]) => items.length > 1 && new Set(values.map((v) => (v ?? '').trim().toLowerCase())).size > 1;
  const inStockOf = (p: PartProduct) => (p.inventory?.stock ?? 0) - (p.inventory?.reserved ?? 0) > 0;

  const label = 'sticky start-0 z-10 bg-card px-3 py-3 text-start text-xs font-bold text-muted align-top';
  const cell = (diff = false) => `px-3 py-3 align-top text-sm text-brand-ink ${diff ? 'bg-amber-50 font-bold' : ''}`;

  return (
    <div className="container-xl py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-brand-ink md:text-3xl">{t('cmpTitle')}</h1>
        {ready && ids.length > 0 ? (
          <button type="button" onClick={clearCompare} className="text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('cmpClear')}</button>
        ) : null}
      </div>

      {loading ? (
        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3" aria-busy="true">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-2xl" />)}
        </div>
      ) : failed ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-6 text-center" role="alert">
          <p className="font-bold text-brand-ink">{t('partsErrorTitle')}</p>
          <Button className="mt-3" onClick={() => { setFound(null); setRetry((n) => n + 1); }}>{t('partsRetry')}</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center">
          <p className="text-lg font-bold text-brand-ink">{t('cmpEmptyTitle')}</p>
          <p className="mt-1 text-sm text-muted">{t('cmpEmptyBody')}</p>
          <Link href="/vehicles" className="mt-4 inline-block"><Button>{t('favBrowse')}</Button></Link>
        </div>
      ) : (
        <>
          {items.length === 1 ? <p className="mt-2 text-sm font-semibold text-muted">{t('cmpNeedTwo')}</p> : <p className="mt-2 text-sm text-muted">{t('cmpDiffNote')}</p>}
          <div className="mt-5 overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[34rem] table-fixed border-collapse text-start">
              <caption className="sr-only">{t('cmpTitle')}</caption>
              <colgroup>
                <col className="w-28 md:w-40" />
                {items.map((p) => <col key={p.id} />)}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={label}><span className="sr-only">{t('cmpTitle')}</span></th>
                  {items.map((p) => {
                    const name = partName(p.translations, p.sku);
                    const image = p.images?.[0]?.url;
                    return (
                      <th key={p.id} scope="col" className="px-3 py-3 text-start align-top font-normal">
                        <Link href={`/parts/${p.id}`} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                          <span className="relative block aspect-[4/3] overflow-hidden rounded-xl bg-slate-100">
                            {image ? <PhotoImage url={image} alt={name} sizes="(min-width: 768px) 25vw, 40vw" className="object-cover" /> : <span className="grid h-full w-full place-items-center text-slate-400"><PartsIcon width={40} height={40} strokeWidth={1.3} /></span>}
                          </span>
                          <span className="mt-2 line-clamp-3 block text-sm font-bold leading-snug text-brand-ink">{name}</span>
                        </Link>
                        <button type="button" onClick={() => removeCompare(p.id)} className="mt-1 text-xs font-bold text-muted underline underline-offset-4 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('cmpRemove')}</button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <th scope="row" className={label}>{t('cmpRowPrice')}</th>
                  {items.map((p, i) => (
                    <td key={p.id} className={cell(false)}>
                      <span className="block text-lg" dir="ltr" style={{ textAlign: 'start' }}><PriceTag product={p} /></span>
                      {lowest !== null && prices[i] === lowest ? <span className="mt-1 inline-block"><Badge tone="green">{t('cmpLowest')}</Badge></span> : null}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('cmpRowStock')}</th>
                  {items.map((p) => <td key={p.id} className={cell(false)}><Badge tone={inStockOf(p) ? 'green' : 'red'}>{inStockOf(p) ? t('available') : t('outOfStock')}</Badge></td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('pdBrand')}</th>
                  {items.map((p) => <td key={p.id} className={cell(differs(items.map((x) => x.brand)))}>{p.brand?.trim() || '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('cmpRowOrigin')}</th>
                  {items.map((p) => <td key={p.id} className={cell(differs(items.map((x) => x.countryOfOrigin)))}>{p.countryOfOrigin?.trim() ? <CountryOrigin value={p.countryOfOrigin} /> : '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('partsCode')}</th>
                  {items.map((p) => <td key={p.id} className={cell(differs(items.map((x) => x.partCode)))} dir="ltr" style={{ textAlign: 'start' }}>{p.partCode?.trim() || '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('pdOem')}</th>
                  {items.map((p) => <td key={p.id} className={cell(differs(items.map((x) => x.oemReference)))} dir="ltr" style={{ textAlign: 'start' }}>{p.oemReference?.trim() || '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('cmpRowFits')}</th>
                  {items.map((p) => <td key={p.id} className={cell(false)}><FitBadge compatibility={p.compatibility} /></td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('pdCompat')}</th>
                  {items.map((p) => {
                    const families = groupCompatibility(p.compatibility ?? []).map((f) => f.name);
                    return (
                      <td key={p.id} className={cell(false)} dir="ltr" style={{ textAlign: 'start' }}>
                        {families.length === 0 ? '—' : families.slice(0, SHOWN_VEHICLES).join(' · ')}
                        {families.length > SHOWN_VEHICLES ? <span className="text-muted"> +{families.length - SHOWN_VEHICLES}</span> : null}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <th scope="row" className={label}><span className="sr-only">{t('addToCart')}</span></th>
                  {items.map((p) => {
                    const done = state[p.id] === 'added';
                    return (
                      <td key={p.id} className="px-3 py-3 align-top">
                        <Button className={`w-full whitespace-nowrap px-2 text-sm ${done ? 'bg-brand-ink text-brand-bone hover:bg-brand-ink' : ''}`} disabled={!inStockOf(p) || state[p.id] === 'adding'} aria-busy={state[p.id] === 'adding'} onClick={() => void add(p)}>
                          {done ? (<><CheckIcon width={16} height={16} className="text-brand-lime" />{t('cartAddedShort')}</>) : (<><CartIcon width={16} height={16} />{t('addToCart')}</>)}
                        </Button>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
