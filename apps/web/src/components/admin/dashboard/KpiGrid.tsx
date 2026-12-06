'use client';
import { useLocale } from '@/components/LocaleProvider';
import { CashIcon, CartIcon, CheckCircleIcon } from '@/components/ui/Icons';
import { ReturnsIcon, PackageIcon } from '@/components/admin/AdminIcons';
import type { TranslationKey } from '@/lib/i18n';
import { ChangeBadge } from './parts';
import type { Stats } from './types';

type Sales = NonNullable<Stats['sales']>;

/**
 * The five headline figures of the period. Revenue is the card that stands out (charcoal with the lime figure); the
 * others are white. Each compares with the period right before when the server has one. Returns have no earlier figure
 * from the API, so that card says there is nothing to compare rather than inventing a trend.
 */
export default function KpiGrid({ sales, money, num, vs }: { sales: Sales; money: (v: string | number) => string; num: (n: number) => string; vs: string }) {
  const { t } = useLocale();
  const cards: { label: TranslationKey; value: string; sub?: string; change: number | null | undefined; icon: React.ReactNode; hero?: boolean }[] = [
    { label: 'dbxKpiRevenue', value: money(sales.revenue), change: sales.change.revenue, icon: <CashIcon width={22} height={22} />, hero: true },
    { label: 'dshOrders', value: num(sales.orders), change: sales.change.orders, icon: <CheckCircleIcon width={22} height={22} /> },
    { label: 'dbxKpiReturns', value: num(sales.returns.orders), sub: Number(sales.returns.amount) > 0 ? money(sales.returns.amount) : undefined, change: null, icon: <ReturnsIcon width={22} height={22} /> },
    { label: 'dshAvg', value: money(sales.averageOrder), change: sales.change.averageOrder, icon: <CartIcon width={22} height={22} /> },
    { label: 'dbxKpiUnits', value: num(sales.units), change: sales.change.units, icon: <PackageIcon width={22} height={22} /> },
  ];
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
      {cards.map((c, i) => (
        <li key={c.label} className={`flex min-h-[7.5rem] flex-col justify-between rounded-2xl p-4 ${i === 0 ? 'col-span-2 bg-brand-ink text-brand-bone md:col-span-1' : 'border border-border bg-card'}`}>
          <div className="flex items-start justify-between gap-2">
            <p className={`text-sm font-bold ${c.hero ? 'text-brand-bone/75' : 'text-brand-ink/70'}`}>{t(c.label)}</p>
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${c.hero ? 'bg-white/10 text-brand-lime' : 'bg-brand-lime/25 text-brand-ink'}`}>{c.icon}</span>
          </div>
          <div>
            <p className={`mt-2 text-2xl font-extrabold leading-tight md:text-[1.7rem] ${c.hero ? 'text-brand-lime' : 'text-brand-ink'}`} dir="ltr" style={{ textAlign: 'start' }}>{c.value}</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
              {c.sub ? <span className={`font-semibold ${c.hero ? 'text-brand-bone/70' : 'text-muted'}`} dir="ltr">{c.sub}</span> : null}
              <span className={c.hero ? '[&_span]:!text-brand-bone/70 [&_span[class*=text-green]]:!text-brand-lime [&_span[class*=text-red]]:!text-red-300' : ''}><ChangeBadge pct={c.change} /></span>
            </p>
            {c.hero ? <p className="mt-0.5 text-[0.7rem] text-brand-bone/60">{vs}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
