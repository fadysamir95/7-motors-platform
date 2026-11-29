'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { formatNumber, formatPrice } from '@/lib/format';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import { PageHeader, Panel, filterControl } from '@/components/admin/kit';

type Totals = { revenue: string; orders: number; units: number; averageOrder: string };
type Report = {
  from: string;
  to: string;
  days: number;
  previous: { from: string; to: string };
  summary: Totals;
  previousSummary: Totals;
  change: { revenue: number | null; orders: number | null; units: number | null; averageOrder: number | null };
  daily: { date: string; orders: number; revenue: string }[];
  topProducts: { id: string; sku: string; name: string; units: number; revenue: string }[];
  slowMovers: { id: string; sku: string; name: string; stock: number }[];
};

const DAY_MS = 86_400_000;
const PRESETS = ['7', '30', '90'] as const;

/** Today's date in the shop's time zone (Cairo), as YYYY-MM-DD. */
const cairoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** One CSV cell. A cell that starts with = + - or @ would be run as a formula by a spreadsheet, so it is marked as text. */
const csvCell = (v: string | number) => {
  const text = String(v);
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

function Change({ pct }: { pct: number | null }) {
  const { t } = useLocale();
  if (pct === null) return <span className="text-xs font-semibold text-muted">{t('rpNoCompare')}</span>;
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-extrabold ${up ? 'text-green-700' : 'text-red-700'}`} dir="ltr">
      {up ? '▲' : '▼'} {Math.abs(pct).toLocaleString('en', { maximumFractionDigits: 1 })}%
    </span>
  );
}

/** Revenue per day as bars. Drawn with plain SVG (no chart library); the labels are ordinary text around it. */
function Bars({ daily, label, money }: { daily: Report['daily']; label: string; money: (v: number) => string }) {
  const values = daily.map((d) => Number(d.revenue));
  const max = Math.max(...values, 0);
  const W = 600;
  const H = 100;
  const gap = daily.length > 60 ? 0.4 : 1.5;
  const bar = W / daily.length;
  return (
    <div dir="ltr" className="mt-2">
      <p className="text-xs font-semibold text-slate-500">{money(max)}</p>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label} className="mt-1 h-44 w-full">
        <line x1="0" y1={H} x2={W} y2={H} stroke="currentColor" strokeOpacity="0.25" vectorEffect="non-scaling-stroke" />
        {daily.map((d, i) => {
          const h = max > 0 ? (values[i] / max) * (H - 2) : 0;
          return (
            <rect key={d.date} x={i * bar + gap / 2} y={H - h} width={Math.max(bar - gap, 0.4)} height={h} className="fill-brand-ink">
              <title>{`${d.date}: ${money(values[i])} · ${d.orders}`}</title>
            </rect>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-xs font-semibold text-slate-500">
        <span>{daily[0]?.date}</span>
        {daily.length > 2 ? <span>{daily[Math.floor(daily.length / 2)]?.date}</span> : null}
        <span>{daily[daily.length - 1]?.date}</span>
      </div>
    </div>
  );
}

export default function AdminReportsPage() {
  const { t, locale } = useLocale();
  const [preset, setPreset] = useState<'7' | '30' | '90' | 'custom'>('30');
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [report, setReport] = useState<{ key: string; data: Report | null; failed: boolean } | null>(null);

  // The period is set after mount: "today" depends on the clock, which the server must not guess.
  useEffect(() => {
    const to = cairoToday();
    Promise.resolve().then(() => {
      setRange({ from: shift(to, -29), to });
      setCustom({ from: shift(to, -29), to });
    });
  }, []);

  const key = range ? `${range.from}|${range.to}` : '';
  useEffect(() => {
    if (!range) return;
    let alive = true;
    apiGet<Report>(`/dashboard/reports?from=${range.from}&to=${range.to}`)
      .then((data) => alive && setReport({ key, data, failed: false }))
      .catch(() => alive && setReport({ key, data: null, failed: true }));
    return () => {
      alive = false;
    };
    // `key` covers both ends of the period.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const choose = (next: (typeof PRESETS)[number]) => {
    const to = cairoToday();
    setPreset(next);
    setRange({ from: shift(to, -(Number(next) - 1)), to });
  };
  const applyCustom = (next: { from: string; to: string }) => {
    setCustom(next);
    if (/^\d{4}-\d{2}-\d{2}$/.test(next.from) && /^\d{4}-\d{2}-\d{2}$/.test(next.to) && next.from <= next.to) setRange(next);
  };

  const money = (v: string | number) => formatPrice(Number(v), locale);
  const loading = !range || report?.key !== key;
  const data = !loading && !report?.failed ? report?.data ?? null : null;

  const exportCsv = () => {
    if (!data) return;
    const row = (...cells: (string | number)[]) => cells.map(csvCell).join(',');
    const lines = [
      row(t('rpTitle'), `${data.from} → ${data.to}`),
      row(t('rpRevenue'), data.summary.revenue),
      row(t('rpOrders'), data.summary.orders),
      row(t('rpUnits'), data.summary.units),
      row(t('rpAvg'), data.summary.averageOrder),
      '',
      row(t('rpDay'), t('rpOrders'), t('rpRevenue')),
      ...data.daily.map((d) => row(d.date, d.orders, d.revenue)),
      '',
      row(t('rpTop')),
      row('SKU', t('rpPart'), t('rpUnitsCol'), t('rpRevenueCol')),
      ...data.topProducts.map((p) => row(p.sku, p.name, p.units, p.revenue)),
      '',
      row(t('rpSlow')),
      row('SKU', t('rpPart'), t('rpStock')),
      ...data.slowMovers.map((p) => row(p.sku, p.name, p.stock)),
    ];
    // The BOM makes Excel read the file as UTF-8, so Arabic names are not garbled.
    const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `sales-report-${data.from}_${data.to}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Released a moment later: revoking at once can cancel the download before the browser has started it.
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  const chip = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-brand-ink ${active ? 'bg-card text-brand-ink shadow-sm' : 'text-brand-ink/60 hover:text-brand-ink'}`;

  const cards = data
    ? [
        { label: t('rpRevenue'), value: money(data.summary.revenue), before: money(data.previousSummary.revenue), pct: data.change.revenue },
        { label: t('rpOrders'), value: formatNumber(data.summary.orders, locale), before: formatNumber(data.previousSummary.orders, locale), pct: data.change.orders },
        { label: t('rpUnits'), value: formatNumber(data.summary.units, locale), before: formatNumber(data.previousSummary.units, locale), pct: data.change.units },
        { label: t('rpAvg'), value: money(data.summary.averageOrder), before: money(data.previousSummary.averageOrder), pct: data.change.averageOrder },
      ]
    : [];

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader
        title={t('rpTitle')}
        subtitle={t('rpSub')}
        actions={
          <button type="button" onClick={exportCsv} disabled={!data} className="inline-flex h-11 items-center rounded-lg border border-border bg-card px-5 text-sm font-bold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-50">
            {t('rpExport')}
          </button>
        }
      />

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <div role="group" aria-label={t('rpTitle')} className="inline-flex rounded-xl bg-slate-200 p-1">
          {PRESETS.map((p) => (
            <button key={p} type="button" aria-pressed={preset === p} onClick={() => choose(p)} className={chip(preset === p)}>{t(`rp${p}` as 'rp7' | 'rp30' | 'rp90')}</button>
          ))}
          <button type="button" aria-pressed={preset === 'custom'} onClick={() => setPreset('custom')} className={chip(preset === 'custom')}>{t('rpCustom')}</button>
        </div>
        {preset === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-brand-ink">
            <label className="inline-flex items-center gap-2">{t('rpFrom')}<input suppressHydrationWarning type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => applyCustom({ ...custom, from: e.target.value })} className={filterControl} /></label>
            <label className="inline-flex items-center gap-2">{t('rpTo')}<input suppressHydrationWarning type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => applyCustom({ ...custom, to: e.target.value })} className={filterControl} /></label>
          </div>
        ) : null}
      </div>
      <p className="mt-3 text-sm text-muted">{t('rpNote')}</p>

      {loading ? (
        <div className="grid min-h-[40vh] place-items-center"><CarLoader label={t('loadingLabel')} /></div>
      ) : !data ? (
        <p role="alert" className="mt-6 rounded-xl bg-red-50 px-4 py-3 font-semibold text-red-800">{t('admLoadError')}</p>
      ) : (
        <>
          <p className="mt-4 text-sm font-semibold text-brand-ink">
            <bdi dir="ltr">{data.from} → {data.to}</bdi>{' '}
            <span className="text-muted">· {t('rpCompared')} <bdi dir="ltr">{data.previous.from} → {data.previous.to}</bdi></span>
          </p>

          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map((c) => (
              <Panel key={c.label}>
                <p className="text-sm font-bold text-muted">{c.label}</p>
                <p className="mt-1 text-2xl text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{c.value}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted"><Change pct={c.pct} /><span dir="ltr">{c.before}</span></p>
              </Panel>
            ))}
          </div>

          <Panel title={t('rpChart')} className="mt-4">
            {Number(data.summary.revenue) > 0 ? <Bars daily={data.daily} label={t('rpChart')} money={(v) => money(v)} /> : <p className="mt-3 text-sm font-semibold text-muted">{t('rpNoSales')}</p>}
          </Panel>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Panel title={t('rpTop')} className="min-w-0">
              {data.topProducts.length === 0 ? (
                <p className="mt-3 text-sm font-semibold text-muted">{t('rpNoSales')}</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs font-bold text-muted">
                      <tr><th scope="col" className="py-2 text-start">{t('rpPart')}</th><th scope="col" className="px-4 py-2 text-center">{t('rpUnitsCol')}</th><th scope="col" className="py-2 text-end">{t('rpRevenueCol')}</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.topProducts.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 pe-3"><span className="block font-bold text-brand-ink"><bdi>{p.name}</bdi></span><span className="block text-xs text-muted"><bdi dir="ltr">{p.sku}</bdi></span></td>
                          <td className="px-4 py-2 text-center font-extrabold">{formatNumber(p.units, locale)}</td>
                          <td className="whitespace-nowrap py-2 text-end font-semibold"><bdi dir="ltr">{money(p.revenue)}</bdi></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel title={t('rpSlow')} className="min-w-0">
              <p className="mt-1 text-sm text-muted">{t('rpSlowHint')}</p>
              {data.slowMovers.length === 0 ? (
                <p className="mt-3 text-sm font-semibold text-muted">{t('rpNoSlow')}</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs font-bold text-muted">
                      <tr><th scope="col" className="py-2 text-start">{t('rpPart')}</th><th scope="col" className="py-2 text-end">{t('rpStock')}</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {data.slowMovers.map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 pe-3"><span className="block font-bold text-brand-ink"><bdi>{p.name}</bdi></span><span className="block text-xs text-muted"><bdi dir="ltr">{p.sku}</bdi></span></td>
                          <td className="py-2 text-end font-extrabold">{formatNumber(p.stock, locale)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
