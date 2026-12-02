'use client';
import { useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';

export type SeriesPoint = { start: string; orders: number; revenue: string };
export type Bucket = 'day' | 'week' | 'month';

const parse = (s: string) => new Date(`${s}T00:00:00Z`);

/** Bars of revenue over time, with the exact figures on hover, tap or keyboard focus. Plain HTML (no chart library). */
export default function SalesChart({ series, bucket, money, ordersLabel }: { series: SeriesPoint[]; bucket: Bucket; money: (v: number) => string; ordersLabel: string }) {
  const { t, locale, dir } = useLocale();
  const [active, setActive] = useState<number | null>(null);
  const tag = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB';
  const fmt = (opts: Intl.DateTimeFormatOptions, s: string) => new Intl.DateTimeFormat(tag, { timeZone: 'UTC', ...opts }).format(parse(s));
  const label = (s: string) =>
    bucket === 'month' ? fmt({ month: 'short', year: 'numeric' }, s) : bucket === 'week' ? t('dshWeekOf').replace('{d}', fmt({ day: 'numeric', month: 'short' }, s)) : fmt({ day: 'numeric', month: 'short', year: 'numeric' }, s);
  const short = (s: string) => (bucket === 'month' ? fmt({ month: 'short' }, s) : fmt({ day: 'numeric', month: 'short' }, s));

  const values = series.map((p) => Number(p.revenue));
  const max = Math.max(...values, 0);
  const focusable = series.length <= 60;
  const shown = active !== null ? series[active] : null;
  const ticks = [0, Math.floor((series.length - 1) / 2), series.length - 1].filter((v, i, a) => series.length > 0 && a.indexOf(v) === i);

  return (
    <div dir="ltr">
      <p dir={dir} className="min-h-6 text-sm font-bold text-brand-ink" aria-live="polite">
        {shown ? `${label(shown.start)}: ${money(Number(shown.revenue))} · ${shown.orders} ${ordersLabel}` : <span className="font-semibold text-muted">{money(max)}</span>}
      </p>
      <div className="relative mt-1 h-48 border-b border-slate-300">
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-slate-200" aria-hidden="true" />
        <div className="absolute inset-0 flex items-end gap-px" role="img" aria-label={t('dshChartTitle')} onPointerLeave={() => setActive(null)}>
          {series.map((p, i) => {
            const pct = max > 0 ? (values[i] / max) * 100 : 0;
            return (
              <div
                key={p.start}
                className="flex h-full min-w-0 flex-1 items-end"
                onPointerEnter={() => setActive(i)}
                onPointerDown={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                tabIndex={focusable ? 0 : undefined}
                aria-label={focusable ? `${label(p.start)}: ${money(values[i])}, ${p.orders} ${ordersLabel}` : undefined}
              >
                <div
                  className={`w-full rounded-t-sm transition-colors ${active === i ? 'bg-brand-lime-dark' : 'bg-brand-ink'}`}
                  style={{ height: values[i] > 0 ? `max(${pct}%, 2px)` : '0' }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-1 flex justify-between text-xs font-semibold text-slate-500" aria-hidden="true">
        {ticks.map((i) => <span key={i}>{short(series[i].start)}</span>)}
      </div>
    </div>
  );
}
