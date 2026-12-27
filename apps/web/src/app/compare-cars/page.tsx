'use client';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { apiGet } from '@/lib/api';
import { clearCarCompare, removeCarCompare, useCarCompare } from '@/lib/compare-cars';
import { colorKey } from '@/lib/car-colors';
import { formatNumber, formatPrice } from '@/lib/format';
import { listingPlace } from '@/lib/governorates';
import { conditionLabels } from '@/lib/car-condition';
import type { TranslationKey } from '@/lib/i18n';
import { useLocale } from '@/components/LocaleProvider';
import CarInterest from '@/components/CarInterest';
import InspectionBadge from '@/components/InspectionBadge';
import PhotoImage from '@/components/PhotoImage';
import PriceText from '@/components/PriceText';
import { Button } from '@/components/ui/Button';
import { Badge, Skeleton } from '@/components/ui/Feedback';
import { CarIcon } from '@/components/ui/Icons';

type Listing = {
  id: string;
  year: number;
  price: string | number;
  mileage: number;
  transmission: string;
  fuelType: string;
  condition: string;
  color?: string | null;
  inspectionGovernorate?: string | null;
  trafficUnit?: string | null;
  trimLevel?: string | null;
  inspectionReportUrl?: string | null;
  model?: { name: string } | null;
  images?: { url: string; sortOrder?: number }[];
};

const noop = () => () => {};

/** The words the listing form stores, shown in the page language (an unknown word is shown as it is). */
const VALUE_LABELS: Record<string, TranslationKey> = { automatic: 'valAutomatic', manual: 'valManual', petrol: 'valPetrol', diesel: 'valDiesel' };

/** Up to three cars side by side. The list is in this browser; the API only supplies the public listing details. */
export default function CompareCarsPage() {
  const { t, locale } = useLocale();
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const ids = useCarCompare();
  const key = ids.join(',');
  const [found, setFound] = useState<{ key: string; items: Listing[] } | { key: string; failed: true } | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!ready || !key) return;
    let alive = true;
    apiGet<Listing[]>(`/marketplace/listings/by-ids?ids=${key}`)
      .then((items) => alive && setFound({ key, items: Array.isArray(items) ? items : [] }))
      .catch(() => alive && setFound({ key, failed: true }));
    return () => {
      alive = false;
    };
  }, [ready, key, retry]);

  // A listing that is sold, paused or past its date is dropped from the list once the API no longer returns it.
  useEffect(() => {
    if (found && found.key === key && 'items' in found) {
      const known = new Set(found.items.map((l) => l.id));
      for (const id of ids) if (!known.has(id)) removeCarCompare(id);
    }
  }, [found, key, ids]);

  const current = found?.key === key ? found : null;
  const items = current && 'items' in current ? current.items.filter((l) => ids.includes(l.id)) : [];
  const failed = !!current && 'failed' in current;
  const loading = !ready || (ids.length > 0 && !current);

  const word = (v?: string | null) => {
    if (!v) return '—';
    const k = VALUE_LABELS[v.trim().toLowerCase()];
    return k ? t(k) : v;
  };
  const title = (l: Listing) => `${l.model?.name?.startsWith('Renault') ? l.model.name : `Renault ${l.model?.name ?? ''}`.trim()} ${l.year}`;
  const prices = items.map((l) => Number(l.price));
  const miles = items.map((l) => l.mileage);
  const unique = (list: number[], best: number) => items.length > 1 && list.filter((x) => x === best).length === 1;
  const lowestPrice = unique(prices, Math.min(...prices)) ? Math.min(...prices) : null;
  const lowestMiles = unique(miles, Math.min(...miles)) ? Math.min(...miles) : null;
  const differs = (values: (string | number | null | undefined)[]) => items.length > 1 && new Set(values.map((v) => String(v ?? '').trim().toLowerCase())).size > 1;

  const label = 'sticky start-0 z-10 bg-card px-3 py-3 text-start text-xs font-bold text-muted align-top';
  const cell = (diff = false) => `px-3 py-3 align-top text-sm text-brand-ink ${diff ? 'bg-amber-50 font-bold' : ''}`;

  return (
    <div className="container-xl py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-brand-ink md:text-3xl">{t('ccTitle')}</h1>
        {ready && ids.length > 0 ? (
          <button type="button" onClick={clearCarCompare} className="text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('cmpClear')}</button>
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
          <p className="text-lg font-bold text-brand-ink">{t('ccEmptyTitle')}</p>
          <p className="mt-1 text-sm text-muted">{t('ccEmptyBody')}</p>
          <Link href="/marketplace" className="mt-4 inline-block"><Button>{t('ccBrowse')}</Button></Link>
        </div>
      ) : (
        <>
          {items.length === 1 ? <p className="mt-2 text-sm font-semibold text-muted">{t('ccNeedTwo')}</p> : <p className="mt-2 text-sm text-muted">{t('ccDiffNote')}</p>}
          <div className="mt-5 overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[34rem] table-fixed border-collapse text-start">
              <caption className="sr-only">{t('ccTitle')}</caption>
              <colgroup>
                <col className="w-28 md:w-40" />
                {items.map((l) => <col key={l.id} />)}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col" className={label}><span className="sr-only">{t('ccTitle')}</span></th>
                  {items.map((l) => {
                    const photo = [...(l.images ?? [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))[0]?.url;
                    return (
                      <th key={l.id} scope="col" className="px-3 py-3 text-start align-top font-normal">
                        <Link href={`/marketplace/${l.id}`} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                          <span className="relative block aspect-[4/5] overflow-hidden rounded-xl bg-black">
                            {photo ? <PhotoImage url={photo} alt={title(l)} sizes="(min-width: 768px) 25vw, 40vw" className="object-contain" /> : <span className="grid h-full w-full place-items-center bg-brand-ink text-white/30"><CarIcon width={40} height={40} strokeWidth={1.3} /></span>}
                          </span>
                          <span className="mt-2 line-clamp-2 block text-sm font-bold leading-snug text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{title(l)}</span>
                        </Link>
                        <button type="button" onClick={() => removeCarCompare(l.id)} className="mt-1 text-xs font-bold text-muted underline underline-offset-4 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('ccRemove')}</button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                <tr>
                  <th scope="row" className={label}>{t('cmpRowPrice')}</th>
                  {items.map((l, i) => (
                    <td key={l.id} className={cell(false)}>
                      <span className="block text-lg" dir="ltr" style={{ textAlign: 'start' }}><PriceText value={formatPrice(l.price, locale)} /></span>
                      {lowestPrice !== null && prices[i] === lowestPrice ? <span className="mt-1 inline-block"><Badge tone="green">{t('cmpLowest')}</Badge></span> : null}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('year')}</th>
                  {items.map((l) => <td key={l.id} className={cell(differs(items.map((x) => x.year)))} dir="ltr" style={{ textAlign: 'start' }}>{l.year}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('mileage')}</th>
                  {items.map((l) => (
                    <td key={l.id} className={cell(false)}>
                      <span dir="ltr" className="block" style={{ textAlign: 'start' }}>{formatNumber(l.mileage, locale)} {t('km')}</span>
                      {lowestMiles !== null && l.mileage === lowestMiles ? <span className="mt-1 inline-block"><Badge tone="green">{t('ccLowestMileage')}</Badge></span> : null}
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('transmission')}</th>
                  {items.map((l) => <td key={l.id} className={cell(differs(items.map((x) => x.transmission)))}>{word(l.transmission)}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('fuelType')}</th>
                  {items.map((l) => <td key={l.id} className={cell(differs(items.map((x) => x.fuelType)))}>{word(l.fuelType)}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('condition')}</th>
                  {items.map((l) => <td key={l.id} className={cell(differs(items.map((x) => x.condition)))}>{conditionLabels(l.condition, t).join(' · ') || '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('nlTrim')}</th>
                  {items.map((l) => <td key={l.id} className={cell(differs(items.map((x) => x.trimLevel)))}>{l.trimLevel ? t(`trim${l.trimLevel}` as TranslationKey) : '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('nlColor')}</th>
                  {items.map((l) => <td key={l.id} className={cell(differs(items.map((x) => x.color)))}>{colorKey(l.color) ? t(colorKey(l.color) as TranslationKey) : '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('ldLocation')}</th>
                  {items.map((l) => <td key={l.id} className={cell(differs(items.map((x) => listingPlace(x, locale))))}>{listingPlace(l, locale) || '—'}</td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}>{t('ccReport')}</th>
                  {items.map((l) => <td key={l.id} className={cell(false)}><InspectionBadge available={Boolean(l.inspectionReportUrl)} /></td>)}
                </tr>
                <tr>
                  <th scope="row" className={label}><span className="sr-only">{t('ccInterest')}</span></th>
                  {items.map((l) => (
                    <td key={l.id} className="px-3 py-3 align-top">
                      <CarInterest listingId={l.id} carName={title(l)} priceText={formatPrice(l.price, locale)} compact />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
