'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiGet, assetUrl } from '@/lib/api';
import { formatNumber, formatPrice } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { useLocale } from '@/components/LocaleProvider';
import { Skeleton } from '@/components/ui/Feedback';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';
import { NAV } from '@/components/admin/AdminShell';
import { PageHeader, Panel, filterControl } from '@/components/admin/kit';
import SalesChart, { type Bucket, type SeriesPoint } from '@/components/admin/SalesChart';
import { ArrowIcon, BoxIcon, CalendarIcon, CarIcon, CartIcon, ClipboardIcon, PartsIcon, WrenchIcon } from '@/components/ui/Icons';
import type { TranslationKey } from '@/lib/i18n';

type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'lastMonth' | 'year' | 'custom';
type Change = { revenue: number | null; orders: number | null; averageOrder: number | null; units: number | null };
type Top = { id: string; sku: string; name: string; image: string | null; units: number; revenue: string };
type BookingCounts = { total: number; awaiting: number; confirmed: number; completed: number; cancelled: number };
type Stats = {
  period: { preset: Preset; from: string; to: string; days: number; bucket: Bucket; previous: { from: string; to: string } };
  sales: null | {
    revenue: string; orders: number; averageOrder: string; units: number; shippingFees: string;
    change: Change; series: SeriesPoint[]; ordersByStatus: Record<string, number>;
    shippedOrders: number; pendingOrders: number; cancelledOrders: number; grossRevenue: string; netRevenue: string; activeOrders: number; returns: { orders: number; amount: string }; topByUnits: Top[]; topByRevenue: Top[];
  };
  bookings: null | { today: BookingCounts; period: BookingCounts; upcoming: number };
  alerts: { lowStock: number | null; outOfStock: number | null; ordersAwaitingPayment: number | null; bookingsAwaitingConfirmation: number | null };
};
type Overview = {
  totalOrders: number; completedOrders: number; totalProducts: number; totalCustomers: number;
  confirmedBookings: number; pendingListings: number; publishedListings: number;
};

const PRESETS: { id: Preset; label: TranslationKey }[] = [
  { id: 'today', label: 'dshToday' }, { id: 'yesterday', label: 'dshYesterday' }, { id: '7d', label: 'dsh7d' }, { id: '30d', label: 'dsh30d' },
  { id: 'month', label: 'dshMonth' }, { id: 'lastMonth', label: 'dshLastMonth' }, { id: 'year', label: 'dshYear' }, { id: 'custom', label: 'dshCustom' },
];
const BAR: Record<string, string> = { green: 'bg-green-600', amber: 'bg-amber-500', blue: 'bg-brand-ink', red: 'bg-red-600', gray: 'bg-slate-400' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function ChangeBadge({ pct }: { pct: number | null }) {
  const { t } = useLocale();
  if (pct === null) return <span className="text-xs font-semibold text-muted">{t('rpNoCompare')}</span>;
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-extrabold ${up ? 'text-green-700' : 'text-red-700'}`} dir="ltr">
      {up ? '▲' : '▼'} {Math.abs(pct).toLocaleString('en', { maximumFractionDigits: 1 })}%
    </span>
  );
}

export default function AdminDashboard() {
  const { t, locale } = useLocale();
  const roles = useAdminRoles();
  const [preset, setPreset] = useState<Preset>('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [bucket, setBucket] = useState<'' | Bucket>('');
  const [topBy, setTopBy] = useState<'units' | 'revenue'>('units');
  const [stats, setStats] = useState<{ key: string; data: Stats | null; failed: boolean } | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);

  const customReady = preset !== 'custom' || (DATE.test(custom.from) && DATE.test(custom.to) && custom.from <= custom.to);
  const qs = new URLSearchParams({ preset, ...(preset === 'custom' ? custom : {}), ...(bucket ? { bucket } : {}) }).toString();
  const key = customReady ? qs : '';

  useEffect(() => {
    if (!key) return;
    let alive = true;
    apiGet<Stats>(`/dashboard/stats?${key}`)
      .then((data) => alive && setStats({ key, data, failed: false }))
      .catch(() => alive && setStats({ key, data: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [key]);

  useEffect(() => {
    let alive = true;
    apiGet('/dashboard/overview').then((d) => alive && setOverview(d)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const loading = Boolean(key) && stats?.key !== key;
  const failed = !loading && Boolean(stats?.failed);
  const data = !loading && !failed ? stats?.data ?? null : null;
  const num = (n: number) => formatNumber(n, locale);
  const money = (v: string | number) => formatPrice(Number(v), locale);

  type Attention = { href: string; label: TranslationKey; count: number | null; icon: React.ReactNode };
  const attention: Attention[] = data
    ? ([
        { href: '/admin/orders', label: 'admPendingOrders', count: data.alerts.ordersAwaitingPayment, icon: <CartIcon width={22} height={22} /> },
        { href: '/admin/bookings?scope=all&status=PENDING_CONFIRMATION', label: 'admPendingBookings', count: data.alerts.bookingsAwaitingConfirmation, icon: <CalendarIcon width={22} height={22} /> },
        { href: '/admin/products?lowStock=1', label: 'admLowStock', count: data.alerts.lowStock, icon: <BoxIcon width={22} height={22} /> },
        { href: '/admin/products?lowStock=1', label: 'dshOutOfStock', count: data.alerts.outOfStock, icon: <BoxIcon width={22} height={22} /> },
      ] as Attention[]).filter((a) => a.count !== null && a.count > 0)
    : [];

  const sales = data?.sales ?? null;
  const top = sales ? (topBy === 'units' ? sales.topByUnits : sales.topByRevenue) : [];
  const statuses = sales?.ordersByStatus ?? {};
  const statusTotal = Object.values(statuses).reduce((s, n) => s + n, 0);
  const orderKinds = Object.keys(STATUS.order).filter((k) => statuses[k]);
  const vs = data ? t('dshVsPrev').replace('{from}', data.period.previous.from).replace('{to}', data.period.previous.to) : '';

  const kpis: { label: TranslationKey; value: string; change?: number | null }[] = sales
    ? [
        { label: 'dshRevenue', value: money(sales.revenue), change: sales.change.revenue },
        { label: 'dshOrders', value: num(sales.orders), change: sales.change.orders },
        { label: 'dshAvg', value: money(sales.averageOrder), change: sales.change.averageOrder },
        { label: 'dshUnits', value: num(sales.units), change: sales.change.units },
      ]
    : [];

  const overviewTiles: { label: TranslationKey; value: number; icon: React.ReactNode }[] = overview
    ? [
        { label: 'admOrdersTotal', value: overview.totalOrders, icon: <CartIcon width={20} height={20} /> },
        { label: 'admDelivered', value: overview.completedOrders, icon: <ClipboardIcon width={20} height={20} /> },
        { label: 'admCustomers', value: overview.totalCustomers, icon: <WrenchIcon width={20} height={20} /> },
        { label: 'admProducts', value: overview.totalProducts, icon: <PartsIcon width={20} height={20} /> },
        { label: 'admConfirmedBookings', value: overview.confirmedBookings, icon: <CalendarIcon width={20} height={20} /> },
        { label: 'admPublishedListings', value: overview.publishedListings, icon: <CarIcon width={20} height={20} /> },
      ]
    : [];

  const bk = data?.bookings ?? null;
  const bkCells = (c: BookingCounts): { label: TranslationKey; value: number; tone: string }[] => [
    { label: 'bkwSumTotal', value: c.total, tone: 'text-brand-ink' },
    { label: 'bkwSumAwaiting', value: c.awaiting, tone: 'text-amber-700' },
    { label: 'bkwSumConfirmed', value: c.confirmed, tone: 'text-brand-ink' },
    { label: 'bkwSumDone', value: c.completed, tone: 'text-green-700' },
    { label: 'bkwSumCancelled', value: c.cancelled, tone: 'text-red-700' },
  ];

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t('admDash')} subtitle={t('admDashSub')} />

      <div className="mt-5 flex flex-wrap items-center gap-2" role="group" aria-label={t('dshPeriodLabel')}>
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={preset === p.id}
            onClick={() => setPreset(p.id)}
            className={`h-10 rounded-full px-4 text-sm font-extrabold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${preset === p.id ? 'bg-brand-ink text-white' : 'border border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`}
          >
            {t(p.label)}
          </button>
        ))}
      </div>
      {preset === 'custom' ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-sm font-bold text-brand-ink">{t('rpFrom')}
            <input suppressHydrationWarning type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom({ ...custom, from: e.target.value })} className={filterControl} />
          </label>
          <label className="inline-flex items-center gap-2 text-sm font-bold text-brand-ink">{t('rpTo')}
            <input suppressHydrationWarning type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value })} className={filterControl} />
          </label>
        </div>
      ) : null}
      {data ? <p className="mt-2 text-sm text-muted" dir="ltr" style={{ textAlign: 'start' }}>{data.period.from} → {data.period.to}</p> : null}

      {failed ? <p role="alert" className="mt-5 rounded-2xl bg-red-50 p-5 font-semibold text-red-800">{t('admLoadError')}</p> : null}
      {loading ? <div className="mt-5 grid gap-4 md:grid-cols-4" aria-busy="true">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div> : null}

      {data ? (
        <>
          <section aria-labelledby="needs-attention" className="mt-6">
            <h2 id="needs-attention" className="text-lg font-extrabold text-brand-ink">{t('admNeedsAttention')}</h2>
            {attention.length ? (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {attention.map((a) => (
                  <li key={a.label}>
                    <Link href={a.href} className="group flex h-full items-center gap-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand-ink text-brand-lime">{a.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-3xl font-extrabold leading-none text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{num(a.count ?? 0)}</span>
                        <span className="mt-1 block text-sm font-bold text-brand-ink/80">{t(a.label)}</span>
                      </span>
                      <ArrowIcon width={18} height={18} className="shrink-0 text-brand-ink/50 transition group-hover:text-brand-ink" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 rounded-2xl border border-green-200 bg-green-50 p-4 font-semibold text-green-900">{t('admAllClear')}</p>
            )}
          </section>

          {sales ? (
            <section aria-labelledby="sales-title" className="mt-8">
              <h2 id="sales-title" className="text-lg font-extrabold text-brand-ink">{t('dshSalesTitle')}</h2>
              <ul className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
                {kpis.map((k, i) => (
                  <li key={k.label} className={`rounded-2xl p-4 ${i === 0 ? 'col-span-2 bg-brand-ink text-brand-bone xl:col-span-1' : 'border border-border bg-card'}`}>
                    <p className={`text-sm font-bold ${i === 0 ? 'text-brand-bone/70' : 'text-muted'}`}>{t(k.label)}</p>
                    <p className={`mt-2 text-2xl font-extrabold md:text-3xl ${i === 0 ? 'text-brand-lime' : 'text-brand-ink'}`} dir="ltr" style={{ textAlign: 'start' }}>{k.value}</p>
                    <p className="mt-1">{k.change !== undefined ? <ChangeBadge pct={k.change} /> : null}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted">{vs}</p>
              <p className="mt-1 text-sm font-semibold text-brand-ink">{t('dshGross')}: <span dir="ltr">{money(sales.grossRevenue)}</span> · {t('dshReturned')}: <span dir="ltr">{money(sales.returns.amount)}</span> · {t('dshNet')}: <span dir="ltr">{money(sales.netRevenue)}</span></p>
              <p className="mt-1 text-xs text-muted">{Number(sales.shippingFees) > 0 ? t('dshShipSome').replace('{n}', money(sales.shippingFees)) : t('dshShipNone')} {t('rpNote')}</p>

              <Panel className="mt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-extrabold text-brand-ink">{t('dshChartTitle')}</h3>
                  <label className="inline-flex items-center gap-2 text-sm font-bold text-brand-ink">{t('dshBucketLabel')}
                    <select suppressHydrationWarning value={bucket} onChange={(e) => setBucket(e.target.value as '' | Bucket)} className={`${filterControl} h-10`}>
                      <option value="">{t('dshBucketAuto')}</option>
                      <option value="day">{t('dshBucketDay')}</option>
                      <option value="week">{t('dshBucketWeek')}</option>
                      <option value="month">{t('dshBucketMonth')}</option>
                    </select>
                  </label>
                </div>
                {sales.orders === 0 ? <p className="mt-3 text-muted">{t('dshChartEmpty')}</p> : null}
                <div className={sales.orders === 0 ? 'mt-2 opacity-40' : 'mt-2'}>
                  <SalesChart series={sales.series} bucket={data.period.bucket} money={(v) => money(v)} ordersLabel={t('dshOrders')} />
                </div>
              </Panel>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <Panel title={t('admOrdersByStatus')}>
                  <ul className="mt-3 grid grid-cols-2 gap-2 text-center text-sm sm:grid-cols-4">
                    <li className="rounded-xl bg-green-50 p-2"><span className="block text-xl font-extrabold text-green-800" dir="ltr">{num(sales.shippedOrders)}</span>{t('dshPaid')}</li>
                    <li className="rounded-xl bg-amber-50 p-2"><span className="block text-xl font-extrabold text-amber-800" dir="ltr">{num(sales.pendingOrders)}</span>{t('dshPending')}</li>
                    <li className="rounded-xl bg-red-50 p-2"><span className="block text-xl font-extrabold text-red-800" dir="ltr">{num(sales.cancelledOrders)}</span>{t('dshCancelled')}</li>
                    <li className="rounded-xl bg-slate-100 p-2"><span className="block text-xl font-extrabold text-brand-ink" dir="ltr">{num(sales.returns.orders)}</span>{t('dshReturned')}</li>
                  </ul>
                  {statusTotal ? (
                    <>
                      <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={orderKinds.map((k) => `${t(STATUS.order[k].label)}: ${statuses[k]}`).join('، ')}>
                        {orderKinds.map((k) => <span key={k} className={BAR[STATUS.order[k].tone]} style={{ width: `${(statuses[k] / statusTotal) * 100}%` }} />)}
                      </div>
                      <ul className="mt-3 space-y-1">
                        {orderKinds.map((k) => (
                          <li key={k}>
                            <Link href={k === 'SHIPPED' || k === 'DELIVERED' || k === 'COMPLETED' ? '/admin/sales' : k === 'RETURNED' ? '/admin/returns' : k === 'CANCELLED' ? '/admin/orders' : '/admin/orders'} className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-ink">
                              <span className="inline-flex items-center gap-2 text-brand-ink/80"><span className={`h-2.5 w-2.5 rounded-full ${BAR[STATUS.order[k].tone]}`} aria-hidden="true" />{t(STATUS.order[k].label)}</span>
                              <span className="font-extrabold text-brand-ink" dir="ltr">{num(statuses[k])}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : <p className="mt-3 text-muted">{t('admEmpty')}</p>}
                </Panel>

                <Panel>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-extrabold text-brand-ink">{t('dshTopTitle')}</h3>
                    <div role="group" className="inline-flex overflow-hidden rounded-full border border-border text-xs font-extrabold">
                      {(['units', 'revenue'] as const).map((k) => (
                        <button key={k} type="button" aria-pressed={topBy === k} onClick={() => setTopBy(k)} className={`h-8 px-3 ${topBy === k ? 'bg-brand-ink text-white' : 'bg-card text-brand-ink'}`}>
                          {t(k === 'units' ? 'dshSortUnits' : 'dshSortRevenue')}
                        </button>
                      ))}
                    </div>
                  </div>
                  {top.length ? (
                    <ol className="mt-3 divide-y divide-border">
                      {top.map((p, i) => (
                        <li key={p.id} className="flex items-center gap-3 py-2">
                          <span className="w-5 text-center text-sm font-extrabold text-muted">{i + 1}</span>
                          {p.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={assetUrl(p.image)} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded-lg bg-slate-100 object-cover" />
                          ) : <span className="h-11 w-11 shrink-0 rounded-lg bg-slate-100" aria-hidden="true" />}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-bold text-brand-ink">{p.name}</span>
                            <span className="block text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{p.sku}</span>
                          </span>
                          <span className="text-end text-sm">
                            <span className="block font-extrabold text-brand-ink" dir="ltr">{num(p.units)} ×</span>
                            <span className="block text-xs text-muted">{money(p.revenue)}</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : <p className="mt-3 text-muted">{t('dshTopEmpty')}</p>}
                </Panel>
              </div>
            </section>
          ) : null}

          {bk ? (
            <section aria-labelledby="bk-title" className="mt-8">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="bk-title" className="text-lg font-extrabold text-brand-ink">{t('dshBookingsTitle')}</h2>
                <Link href="/admin/bookings" className="inline-flex h-10 items-center rounded-full bg-brand-ink px-4 text-sm font-extrabold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{t('dshBkOpenToday')}</Link>
              </div>
              {([['dshBkToday', bk.today], ['dshBkPeriod', bk.period]] as [TranslationKey, BookingCounts][]).map(([title, counts]) => (
                <div key={title} className="mt-3">
                  <h3 className="text-sm font-bold text-muted">{t(title)}</h3>
                  <ul className="mt-1 grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {bkCells(counts).map((c) => (
                      <li key={c.label} className="rounded-2xl border border-border bg-card px-4 py-3">
                        <p className="text-xs font-bold text-muted">{t(c.label)}</p>
                        <p className={`mt-1 text-2xl font-extrabold ${c.tone}`} dir="ltr" style={{ textAlign: 'start' }}>{num(c.value)}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <p className="mt-3 text-sm font-bold text-brand-ink">
                <Link href="/admin/bookings?scope=upcoming" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('dshBkUpcoming')}: {num(bk.upcoming)}</Link>
              </p>
            </section>
          ) : null}
        </>
      ) : null}

      {overviewTiles.length ? (
        <section aria-labelledby="more" className="mt-8">
          <h2 id="more" className="text-lg font-extrabold text-brand-ink">{t('dshMore')}</h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {overviewTiles.map((k) => (
              <li key={k.label} className="rounded-2xl border border-border bg-card p-4">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-brand-ink">{k.icon}</span>
                <p className="mt-3 text-2xl font-extrabold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{num(k.value)}</p>
                <p className="mt-0.5 text-sm text-muted">{t(k.label)}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="sections" className="mt-8">
        <h2 id="sections" className="text-lg font-extrabold text-brand-ink">{t('admSections')}</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {NAV.filter((n) => n.href !== '/admin' && canUse(roles, n.roles)).map((n) => (
            <li key={n.href}>
              <Link href={n.href} className="group flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 font-bold text-brand-ink transition hover:border-brand-ink/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                {t(n.label)}
                <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-ink text-brand-bone transition group-hover:bg-brand-lime group-hover:text-brand-ink">
                  <ArrowIcon width={16} height={16} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
