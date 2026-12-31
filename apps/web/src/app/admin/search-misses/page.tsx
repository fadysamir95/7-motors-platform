'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import { Button } from '@/components/ui/Button';
import { PageHeader, Panel, Qty, filterControl } from '@/components/admin/kit';

type Item = { term: string; count: number; lastAt: string; vehicles: { name: string; count: number }[] };
type Result = { key: string; items: Item[]; failed: boolean };

const PERIODS = [7, 30, 90];

/** What shoppers searched for and did not find: what to stock, or which everyday names to add to a part. */
export default function AdminSearchMissesPage() {
  const { t, locale } = useLocale();
  const [days, setDays] = useState(30);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const key = `${days}|${attempt}`;

  useEffect(() => {
    let alive = true;
    apiGet<{ items: Item[] }>(`/admin/search-misses?days=${days}`)
      .then((d) => alive && setResult({ key, items: d.items, failed: false }))
      .catch(() => alive && setResult({ key, items: [], failed: true }));
    return () => {
      alive = false;
    };
  }, [days, key]);

  const date = (iso: string) => new Date(iso).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'short' });

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('apNavSearchMisses')}
        subtitle={t('smSub')}
        actions={
          <select aria-label={t('smPeriod')} value={days} onChange={(e) => setDays(Number(e.target.value))} className={filterControl}>
            {PERIODS.map((n) => <option key={n} value={n}>{t('smDays').replace('{n}', String(n))}</option>)}
          </select>
        }
      />
      <Panel>
        {result?.key !== key ? (
          <div className="grid place-items-center p-10"><CarLoader /></div>
        ) : result.failed ? (
          <div role="alert" className="p-6 text-center">
            <p className="font-semibold text-brand-ink">{t('smFailed')}</p>
            <Button className="mt-3" onClick={() => setAttempt((n) => n + 1)}>{t('hsRetry')}</Button>
          </div>
        ) : result.items.length === 0 ? (
          <p className="p-8 text-center text-muted">{t('smEmpty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="border-b border-border text-xs font-bold text-muted">
                  <th className="p-3 text-start">{t('smTerm')}</th>
                  <th className="p-3 text-start">{t('smCount')}</th>
                  <th className="p-3 text-start">{t('smCars')}</th>
                  <th className="p-3 text-start">{t('smLast')}</th>
                  <th className="p-3" />
                </tr>
              </thead>
              <tbody>
                {result.items.map((i) => (
                  <tr key={i.term} className="border-b border-border last:border-0">
                    <td className="p-3 font-bold text-brand-ink"><bdi>{i.term}</bdi></td>
                    <td className="p-3"><Qty value={i.count} /></td>
                    <td className="p-3 text-muted">
                      {i.vehicles.length ? i.vehicles.map((v) => <bdi key={v.name} className="block">{v.name} ({v.count})</bdi>) : '—'}
                    </td>
                    <td className="whitespace-nowrap p-3 text-muted">{date(i.lastAt)}</td>
                    <td className="p-3 text-end">
                      <Link href={`/admin/products?q=${encodeURIComponent(i.term)}`} className="whitespace-nowrap font-bold text-brand-ink underline">{t('smFind')}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
