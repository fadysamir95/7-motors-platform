'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { formatNumber, formatPrice } from '@/lib/format';
import { useLocale } from '@/components/LocaleProvider';
import { Skeleton } from '@/components/ui/Feedback';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';
import { filterControl } from '@/components/admin/kit';
import { CarIcon, CalendarIcon, CartIcon, PartsIcon } from '@/components/ui/Icons';
import { OrdersIcon, ReportsIcon } from '@/components/admin/AdminIcons';
import type { Bucket } from '@/components/admin/SalesChart';
import type { TranslationKey } from '@/lib/i18n';
import AttentionCards from '@/components/admin/dashboard/AttentionCards';
import KpiGrid from '@/components/admin/dashboard/KpiGrid';
import PeriodPicker from '@/components/admin/dashboard/PeriodPicker';
import { CategoryBars, OrdersDonut, RevenueLineChart } from '@/components/admin/dashboard/Charts';
import { ActivityFeed, RecentTabs } from '@/components/admin/dashboard/RecentPanels';
import { DashCard, EmptyNote, ErrorNote } from '@/components/admin/dashboard/parts';
import type { AuditEntry, BookingCounts, Loaded, Preset, RecentBooking, RecentOrder, Stats } from '@/components/admin/dashboard/types';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ORDER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'];
const SERVICE_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'];
const STOCK_ROLES = ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER'];
const LISTING_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR'];
const AUDIT_ROLES = ['SUPER_ADMIN', 'ADMIN'];

const quick = 'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg border border-border bg-card px-3.5 text-sm font-bold text-brand-ink transition hover:border-brand-ink/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink';

function SkeletonBlocks() {
  return (
    <div className="space-y-8" aria-busy="true" aria-live="polite">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className={`h-32 rounded-2xl ${i === 0 ? 'col-span-2 md:col-span-1' : ''}`} />)}</div>
      <div className="grid gap-4 lg:grid-cols-4"><Skeleton className="h-80 rounded-2xl lg:col-span-2" /><Skeleton className="h-80 rounded-2xl" /><Skeleton className="h-80 rounded-2xl" /></div>
    </div>
  );
}

/** Loads a list once per `reload`; null while loading. Only when `enabled` (the role may see it). */
function useList<T>(path: string, enabled: boolean, reload: number): Loaded<T> | null {
  const key = String(reload);
  const [state, setState] = useState<Loaded<T> | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    apiGet(path)
      .then((d) => alive && setState({ key, data: (Array.isArray(d) ? d : d?.items ?? []) as T, failed: false }))
      .catch(() => alive && setState({ key, data: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [path, enabled, key]);
  return state && state.key === key ? state : null;
}

export default function AdminDashboard() {
  const { t, locale } = useLocale();
  const roles = useAdminRoles();
  const [preset, setPreset] = useState<Preset>('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [bucket, setBucket] = useState<'' | Bucket>('');
  const [reload, setReload] = useState(0);
  const [stats, setStats] = useState<Loaded<Stats> | null>(null);

  const canOrders = canUse(roles, ORDER_ROLES);
  const canBookings = canUse(roles, SERVICE_ROLES);
  const canAudit = canUse(roles, AUDIT_ROLES);
  const rolesKnown = roles.length > 0;

  const customReady = preset !== 'custom' || (DATE.test(custom.from) && DATE.test(custom.to) && custom.from <= custom.to);
  const qs = new URLSearchParams({ preset, ...(preset === 'custom' ? custom : {}), ...(bucket ? { bucket } : {}) }).toString();
  const key = customReady ? `${qs}|${reload}` : '';

  useEffect(() => {
    if (!key) return;
    let alive = true;
    apiGet<Stats>(`/dashboard/stats?${qs}`)
      .then((data) => alive && setStats({ key, data, failed: false }))
      .catch(() => alive && setStats({ key, data: null, failed: true }));
    return () => {
      alive = false;
    };
    // `qs` is part of `key`.
  }, [key, qs]);

  const orders = useList<RecentOrder[]>('/orders?limit=6', rolesKnown && canOrders, reload);
  const bookings = useList<RecentBooking[]>('/bookings?scope=all&limit=6', rolesKnown && canBookings, reload);
  const audit = useList<AuditEntry[]>('/audit-logs?limit=40', rolesKnown && canAudit, reload);

  const loading = Boolean(key) && stats?.key !== key;
  const failed = !loading && Boolean(stats?.failed);
  const data = !loading && !failed ? stats?.data ?? null : null;
  const num = (n: number) => formatNumber(n, locale);
  const money = (v: string | number) => formatPrice(Number(v), locale);
  const sales = data?.sales ?? null;
  const bk = data?.bookings ?? null;
  const vs = data ? t('dshVsPrev').replace('{from}', data.period.previous.from).replace('{to}', data.period.previous.to) : '';
  const range = data ? `${data.period.from} ↔ ${data.period.to}` : '';
  const statusTotal = sales ? Object.values(sales.ordersByStatus).reduce((s, n) => s + n, 0) : 0;
  const refresh = () => setReload((n) => n + 1);

  const bkCells = (c: BookingCounts): [TranslationKey, number, string][] => [
    ['bkwSumTotal', c.total, 'text-brand-ink'], ['bkwSumAwaiting', c.awaiting, 'text-amber-700'], ['bkwSumConfirmed', c.confirmed, 'text-brand-ink'],
    ['bkwSumDone', c.completed, 'text-green-700'], ['bkwSumCancelled', c.cancelled, 'text-red-700'],
  ];
  const recentAllowed = canOrders || canBookings;

  return (
    <div className="px-4 py-6 md:px-6 md:py-8 xl:px-8">
      <div className="mx-auto max-w-[96rem] space-y-8">
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div>
            <h1 className="text-3xl font-extrabold text-brand-ink md:text-4xl">{t('admDash')}</h1>
            <p className="mt-1 text-muted">{t('admDashSub')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canUse(roles, STOCK_ROLES) ? (
              <Link href="/admin/products?new=1" className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg bg-brand-lime px-4 text-sm font-extrabold text-brand-ink transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                <span aria-hidden="true" className="text-lg leading-none">+</span>{t('dbxQuickAddPart')}
              </Link>
            ) : null}
            {canUse(roles, LISTING_ROLES) ? <Link href="/marketplace/new" className={quick}><CarIcon width={17} height={17} />{t('dbxQuickAddCar')}</Link> : null}
            {canOrders ? <Link href="/admin/orders" className={quick}><CartIcon width={17} height={17} />{t('dbxViewOrders')}</Link> : null}
            {canBookings ? <Link href="/admin/bookings" className={quick}><CalendarIcon width={17} height={17} />{t('dbxViewBookings')}</Link> : null}
            <button type="button" onClick={refresh} aria-label={t('dbxRefresh')} title={t('dbxRefresh')} className="grid h-10 w-10 place-items-center rounded-lg border border-border bg-card text-brand-ink transition hover:border-brand-ink/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={loading ? 'animate-spin motion-reduce:animate-none' : ''}>
                <path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 4v5h-5" />
              </svg>
            </button>
            <PeriodPicker preset={preset} custom={custom} range={range} onPreset={setPreset} onCustom={setCustom} />
          </div>
        </header>

        {loading ? <SkeletonBlocks /> : null}
        {failed ? <ErrorNote message={t('admLoadError')} retryLabel={t('hsRetry')} onRetry={refresh} /> : null}

        {data ? (
          <>
            <AttentionCards alerts={data.alerts} num={num} />

            {sales ? (
              <section aria-labelledby="perf-title" className="space-y-4">
                <h2 id="perf-title" className="flex items-center gap-2 text-xl font-extrabold text-brand-ink">{t('dbxPerformance')}<ReportsIcon width={20} height={20} className="text-brand-lime-dark" /></h2>
                <KpiGrid sales={sales} money={money} num={num} vs={vs} />
                <p className="text-xs text-muted">
                  {t('dshGross')}: <span dir="ltr">{money(sales.grossRevenue)}</span> · {t('dshReturned')}: <span dir="ltr">{money(sales.returns.amount)}</span> · {t('dshNet')}: <span dir="ltr">{money(sales.netRevenue)}</span> · {Number(sales.shippingFees) > 0 ? t('dshShipSome').replace('{n}', money(sales.shippingFees)) : t('dshShipNone')} {t('rpNote')}
                </p>

                <div className="grid gap-4 lg:grid-cols-4">
                  <DashCard
                    title={t('dbxRevenueTitle')}
                    icon={<ReportsIcon width={16} height={16} />}
                    className="lg:order-3 lg:col-span-2 ltr:lg:order-1"
                    aside={
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-muted">{t('dshBucketLabel')}
                        <select suppressHydrationWarning value={bucket} onChange={(e) => setBucket(e.target.value as '' | Bucket)} className={`${filterControl} h-9 text-sm`}>
                          <option value="">{t('dshBucketAuto')}</option>
                          <option value="day">{t('dshBucketDay')}</option>
                          <option value="week">{t('dshBucketWeek')}</option>
                          <option value="month">{t('dshBucketMonth')}</option>
                        </select>
                      </label>
                    }
                  >
                    {sales.orders === 0 ? <EmptyNote icon={<ReportsIcon />} title={t('dbxEmptyRevenue')} hint={t('dbxEmptyRevenueHint')} minHeight="min-h-60" /> : <RevenueLineChart series={sales.series} bucket={data.period.bucket} money={money} ordersLabel={t('dbxOrderUnit')} />}
                  </DashCard>
                  <DashCard title={t('dbxOrdersTitle')} icon={<OrdersIcon width={16} height={16} />} className="lg:order-2">
                    {statusTotal === 0 ? <EmptyNote icon={<OrdersIcon />} title={t('dbxEmptyOrdersChart')} hint={t('dbxEmptyOrdersChartHint')} minHeight="min-h-60" /> : <OrdersDonut statuses={sales.ordersByStatus} num={num} period={data.period} />}
                  </DashCard>
                  <DashCard title={t('dbxCatTitle')} icon={<PartsIcon width={16} height={16} />} className="lg:order-1 ltr:lg:order-3">
                    {sales.salesByCategory.length === 0 ? <EmptyNote icon={<PartsIcon />} title={t('dbxEmptyCat')} hint={t('dbxEmptyCatHint')} minHeight="min-h-60" /> : <CategoryBars rows={sales.salesByCategory} money={money} />}
                  </DashCard>
                </div>
              </section>
            ) : null}

            {bk ? (
              <DashCard title={t('dshBookingsTitle')} icon={<CalendarIcon width={16} height={16} />} href="/admin/bookings?scope=upcoming" linkLabel={`${t('dshBkUpcoming')}: ${num(bk.upcoming)}`}>
                <div className="grid gap-4 lg:grid-cols-2">
                  {([['dshBkToday', bk.today], ['dshBkPeriod', bk.period]] as [TranslationKey, BookingCounts][]).map(([title, counts]) => (
                    <div key={title}>
                      <h4 className="text-sm font-bold text-muted">{t(title)}</h4>
                      <ul className="mt-2 grid grid-cols-5 gap-2 text-center">
                        {bkCells(counts).map(([label, value, tone]) => (
                          <li key={label} className="rounded-xl bg-brand-ink/5 px-1 py-2">
                            <p className={`text-xl font-extrabold ${tone}`} dir="ltr">{num(value)}</p>
                            <p className="mt-0.5 text-[0.7rem] font-bold leading-tight text-muted">{t(label)}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </DashCard>
            ) : null}
          </>
        ) : null}

        {(recentAllowed || canAudit) && rolesKnown ? (
          <div className="grid gap-4 xl:grid-cols-3">
            {recentAllowed ? (
              <RecentTabs orders={canOrders ? orders : false} bookings={canBookings ? bookings : false} onRetry={refresh} className={canAudit ? 'xl:col-span-2' : 'xl:col-span-3'} />
            ) : null}
            {canAudit ? <div className={recentAllowed ? '' : 'xl:col-span-3'}><ActivityFeed state={audit} onRetry={refresh} /></div> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
