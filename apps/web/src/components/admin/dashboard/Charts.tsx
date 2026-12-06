'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useLocale } from '@/components/LocaleProvider';
import { STATUS, type Tone } from '@/lib/admin-status';
import type { Bucket, SeriesPoint } from '@/components/admin/SalesChart';
import { useElementWidth } from './parts';
import type { CategorySale } from './types';

const parseDay = (s: string) => new Date(`${s}T00:00:00Z`);

/** A round axis maximum (1, 2, 2.5, 5 times a power of ten) so the grid lines fall on tidy numbers. */
function niceMax(max: number): number {
  if (max <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(max)));
  const f = max / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}
const compact = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : String(Math.round(n)));

const H = 240;
const PAD = { left: 46, right: 14, top: 14, bottom: 30 };

/**
 * Revenue over the period as a smooth line with a soft area under it. Drawn at the real width of its card; the exact
 * figures of a point show on hover, touch or with the arrow keys. Only the current period is drawn: the API sends no
 * series for the one before, so the comparison is the percentage on the card.
 */
export function RevenueLineChart({ series, bucket, money, ordersLabel }: { series: SeriesPoint[]; bucket: Bucket; money: (v: number) => string; ordersLabel: string }) {
  const { t, locale } = useLocale();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const tag = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  const fmt = (opts: Intl.DateTimeFormatOptions, s: string) => new Intl.DateTimeFormat(tag, { timeZone: 'UTC', ...opts }).format(parseDay(s));
  const full = (s: string) => (bucket === 'month' ? fmt({ month: 'long', year: 'numeric' }, s) : bucket === 'week' ? t('dshWeekOf').replace('{d}', fmt({ day: 'numeric', month: 'short' }, s)) : fmt({ day: 'numeric', month: 'long', year: 'numeric' }, s));
  const short = (s: string) => (bucket === 'month' ? fmt({ month: 'short' }, s) : fmt({ day: 'numeric', month: 'short' }, s));

  const values = series.map((p) => Number(p.revenue));
  const top = niceMax(Math.max(...values, 0));
  const innerW = Math.max(width - PAD.left - PAD.right, 1);
  const innerH = H - PAD.top - PAD.bottom;
  const n = series.length;
  const step = n > 1 ? innerW / (n - 1) : 0;
  const x = (i: number) => PAD.left + (n > 1 ? i * step : innerW / 2);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;

  // Smooth curve through the points (Catmull-Rom as cubic Bezier), kept inside the plot so it never dips below zero.
  const pts = values.map((v, i) => [x(i), y(v)] as const);
  const clampY = (v: number) => Math.min(Math.max(v, PAD.top), PAD.top + innerH);
  let line = pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    line += ` C${p1[0] + (p2[0] - p0[0]) / 6},${clampY(p1[1] + (p2[1] - p0[1]) / 6)} ${p2[0] - (p3[0] - p1[0]) / 6},${clampY(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]},${p2[1]}`;
  }
  const area = pts.length ? `${line} L${pts[pts.length - 1][0]},${PAD.top + innerH} L${pts[0][0]},${PAD.top + innerH} Z` : '';
  const ticks = [0, 1, 2, 3, 4].map((k) => (top * k) / 4);
  const labelCount = Math.max(2, Math.min(7, Math.floor(innerW / 80)));
  const labelAt = n <= labelCount ? series.map((_, i) => i) : Array.from({ length: labelCount }, (_, k) => Math.round((k * (n - 1)) / (labelCount - 1)));

  const pick = (clientX: number, rect: DOMRect) => {
    if (n === 0) return;
    const px = clientX - rect.left - PAD.left;
    setActive(n > 1 ? Math.min(Math.max(Math.round(px / step), 0), n - 1) : 0);
  };
  const shown = active !== null ? series[active] : null;
  const tipLeft = active !== null ? Math.min(Math.max(x(active), 96), Math.max(width - 96, 96)) : 0;

  return (
    <div ref={ref} dir="ltr" className="relative w-full" style={{ height: H }}>
      {width > 0 ? (
        <>
          <svg
            width={width}
            height={H}
            role="img"
            aria-label={t('dbxRevenueTitle')}
            tabIndex={0}
            onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
              e.preventDefault();
              setActive((a) => Math.min(Math.max((a ?? (e.key === 'ArrowRight' ? -1 : n)) + (e.key === 'ArrowRight' ? 1 : -1), 0), n - 1));
            }}
            className="touch-pan-y rounded-lg focus-visible:outline-2 focus-visible:outline-brand-ink"
          >
            <defs>
              <linearGradient id="rev-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--lime)" stopOpacity="0.55" />
                <stop offset="100%" stopColor="var(--lime)" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-border" strokeDasharray={v === 0 ? undefined : '3 4'} />
                <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" className="fill-muted text-[11px] font-semibold">{compact(v)}</text>
              </g>
            ))}
            {area ? <path d={area} fill="url(#rev-fill)" /> : null}
            {line ? <path d={line} fill="none" stroke="var(--lime-dark)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /> : null}
            {n <= 40 ? pts.map(([px, py], i) => <circle key={i} cx={px} cy={py} r={active === i ? 5 : 3} className="fill-card" stroke="var(--lime-dark)" strokeWidth="2" />) : null}
            {active !== null ? <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + innerH} className="stroke-brand-ink/30" strokeDasharray="3 3" /> : null}
            {active !== null && n > 40 ? <circle cx={x(active)} cy={y(values[active])} r={5} className="fill-card" stroke="var(--lime-dark)" strokeWidth="2" /> : null}
            {labelAt.map((i) => (
              <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'} className="fill-muted text-[11px] font-semibold">{short(series[i].start)}</text>
            ))}
          </svg>
          {shown && active !== null ? (
            <div role="status" aria-live="polite" className="pointer-events-none absolute top-0 z-10 w-44 -translate-x-1/2 rounded-lg bg-brand-ink px-3 py-2 text-center text-xs text-brand-bone shadow-lg" style={{ left: tipLeft }}>
              <p className="font-semibold text-brand-bone/70">{full(shown.start)}</p>
              <p className="text-sm font-extrabold text-brand-lime">{money(Number(shown.revenue))}</p>
              <p className="text-brand-bone/70">{shown.orders} {ordersLabel}</p>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

const TONE: Record<Tone, { stroke: string; dot: string }> = {
  green: { stroke: 'stroke-green-600', dot: 'bg-green-600' },
  amber: { stroke: 'stroke-amber-500', dot: 'bg-amber-500' },
  blue: { stroke: 'stroke-blue-600', dot: 'bg-blue-600' },
  red: { stroke: 'stroke-red-600', dot: 'bg-red-600' },
  gray: { stroke: 'stroke-slate-400', dot: 'bg-slate-400' },
};
const STATUS_PATH = (k: string) => (k === 'SHIPPED' || k === 'DELIVERED' || k === 'COMPLETED' ? '/admin/sales' : k === 'RETURNED' ? '/admin/returns' : '/admin/orders');

/** Orders placed in the period by status: a donut with the total in the middle and a legend of real counts that link to the lists. */
export function OrdersDonut({ statuses, num, period }: { statuses: Record<string, number>; num: (n: number) => string; period?: { from: string; to: string } }) {
  const { t } = useLocale();
  // The legend counts orders placed in the period, so the list opens on the same days (Cairo, placed date).
  const STATUS_HREF = (k: string) => (period ? `${STATUS_PATH(k)}?from=${period.from}&to=${period.to}` : STATUS_PATH(k));
  const kinds = Object.keys(STATUS.order).filter((k) => statuses[k] > 0);
  const total = kinds.reduce((s, k) => s + statuses[k], 0);
  const R = 50;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center lg:flex-col xl:flex-row">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" role="img" aria-label={kinds.map((k) => `${t(STATUS.order[k].label)}: ${statuses[k]}`).join('، ')}>
          <circle cx="60" cy="60" r={R} fill="none" strokeWidth="14" className="stroke-brand-ink/10" />
          {kinds.map((k) => {
            const len = (statuses[k] / total) * C;
            const seg = <circle key={k} cx="60" cy="60" r={R} fill="none" strokeWidth="14" strokeDasharray={`${Math.max(len - (kinds.length > 1 ? 2 : 0), 0.5)} ${C}`} strokeDashoffset={-offset} className={TONE[STATUS.order[k].tone].stroke} />;
            offset += len;
            return seg;
          })}
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center">
          <span className="text-2xl font-extrabold leading-none text-brand-ink" dir="ltr">{num(total)}</span>
          <span className="mt-1 text-xs text-muted">{t('dbxOrderUnit')}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-0.5">
        {kinds.map((k) => (
          <li key={k}>
            <Link href={STATUS_HREF(k)} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">
              <span className="inline-flex min-w-0 items-center gap-2 text-brand-ink/80"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${TONE[STATUS.order[k].tone].dot}`} aria-hidden="true" /><span className="truncate">{t(STATUS.order[k].label)}</span></span>
              <span className="font-extrabold text-brand-ink" dir="ltr">{num(statuses[k])}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Share of the item revenue by category: the biggest six, the rest together as "other". */
export function CategoryBars({ rows, money }: { rows: CategorySale[]; money: (v: number) => string }) {
  const { t, locale } = useLocale();
  const total = rows.reduce((s, r) => s + Number(r.revenue), 0);
  const name = (r: CategorySale) => (r.id === null ? t('dbxUncategorized') : (locale === 'ar' ? r.nameAr || r.nameEn : r.nameEn || r.nameAr) || r.slug || '');
  const shown = rows.slice(0, 6).map((r) => ({ key: r.id ?? 'none', label: name(r), revenue: Number(r.revenue) }));
  const rest = rows.slice(6).reduce((s, r) => s + Number(r.revenue), 0);
  if (rest > 0) shown.push({ key: 'other', label: t('dbxOther'), revenue: rest });
  return (
    <ul className="space-y-3.5">
      {shown.map((r, i) => {
        const pct = total > 0 ? (r.revenue / total) * 100 : 0;
        return (
          <li key={r.key}>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-bold text-brand-ink">{r.label}</span>
              <span className="shrink-0 font-extrabold text-brand-ink" dir="ltr">{pct.toLocaleString('en', { maximumFractionDigits: 0 })}%</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-brand-ink/10" role="img" aria-label={`${r.label}: ${pct.toFixed(0)}%`}>
              <div className={`h-full rounded-full ${i === 0 ? 'bg-brand-lime-dark' : 'bg-brand-lime'}`} style={{ width: `${Math.max(pct, 1.5)}%` }} />
            </div>
            <p className="mt-1 text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{money(r.revenue)}</p>
          </li>
        );
      })}
    </ul>
  );
}
