'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiGet } from '@/lib/api';
import { formatNumber, formatPrice } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { useLocale } from '@/components/LocaleProvider';
import { Skeleton } from '@/components/ui/Feedback';
import PriceText from '@/components/PriceText';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';
import { NAV } from '@/components/admin/AdminShell';
import { PageHeader, Panel } from '@/components/admin/kit';
import { ArrowIcon, BoxIcon, CalendarIcon, CarIcon, CartIcon, ClipboardIcon, PartsIcon, WrenchIcon } from '@/components/ui/Icons';
import type { TranslationKey } from '@/lib/i18n';

type Overview = {
  totalRevenue: string | number;
  totalOrders: number;
  pendingOrders: number;
  completedOrders: number;
  totalProducts: number;
  lowStockProducts: number;
  totalCustomers: number;
  pendingBookings: number;
  confirmedBookings: number;
  wholesaleRequests: number;
  pendingListings: number;
  publishedListings: number;
  ordersByStatus?: Record<string, number>;
};

const BAR: Record<string, string> = { green: 'bg-green-600', amber: 'bg-amber-500', blue: 'bg-brand-ink', red: 'bg-red-600', gray: 'bg-slate-400' };
const ORDER_ROLES = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'];
const SERVICE_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'];
const LISTING_ROLES = ['SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR'];
const STOCK_ROLES = ['SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER'];

export default function AdminDashboard() {
  const { t, locale } = useLocale();
  const roles = useAdminRoles();
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet('/dashboard/overview')
      .then((d) => alive && setData(d))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  type Attention = { href: string; label: TranslationKey; count: number; roles: string[]; icon: React.ReactNode };
  const attention: Attention[] = data
    ? ([
        { href: '/admin/orders?status=PENDING_PAYMENT', label: 'admPendingOrders', count: data.pendingOrders, roles: ORDER_ROLES, icon: <CartIcon width={22} height={22} /> },
        { href: '/admin/bookings?status=PENDING_CONFIRMATION', label: 'admPendingBookings', count: data.pendingBookings, roles: SERVICE_ROLES, icon: <CalendarIcon width={22} height={22} /> },
        { href: '/admin/listings?status=PENDING_REVIEW', label: 'admPendingListings', count: data.pendingListings, roles: LISTING_ROLES, icon: <CarIcon width={22} height={22} /> },
        { href: '/admin/products?lowStock=1', label: 'admLowStock', count: data.lowStockProducts, roles: STOCK_ROLES, icon: <BoxIcon width={22} height={22} /> },
      ] as Attention[]).filter((a) => a.count > 0 && canUse(roles, a.roles))
    : [];

  const statuses = data?.ordersByStatus ?? {};
  const statusTotal = Object.values(statuses).reduce((s, n) => s + n, 0);
  const orderKinds = Object.keys(STATUS.order).filter((k) => statuses[k]);
  const num = (n: number) => formatNumber(n, locale);

  const kpis: { label: TranslationKey; value: React.ReactNode; icon: React.ReactNode }[] = data
    ? [
        { label: 'admOrdersTotal', value: num(data.totalOrders), icon: <CartIcon width={20} height={20} /> },
        { label: 'admDelivered', value: num(data.completedOrders), icon: <ClipboardIcon width={20} height={20} /> },
        { label: 'admCustomers', value: num(data.totalCustomers), icon: <WrenchIcon width={20} height={20} /> },
        { label: 'admProducts', value: num(data.totalProducts), icon: <PartsIcon width={20} height={20} /> },
        { label: 'admConfirmedBookings', value: num(data.confirmedBookings), icon: <CalendarIcon width={20} height={20} /> },
        { label: 'admPublishedListings', value: num(data.publishedListings), icon: <CarIcon width={20} height={20} /> },
      ]
    : [];

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t('admDash')} subtitle={t('admDashSub')} />

      {failed ? <p role="alert" className="mt-5 rounded-2xl bg-red-50 p-5 font-semibold text-red-800">{t('admLoadError')}</p> : null}

      {!data && !failed ? (
        <div className="mt-5 grid gap-4 md:grid-cols-3" aria-busy="true">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>
      ) : null}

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
                        <span className="block text-3xl font-extrabold leading-none text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{num(a.count)}</span>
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

          <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <section className="relative overflow-hidden rounded-2xl bg-brand-ink p-6 text-brand-bone">
              <p className="text-sm font-bold text-brand-bone/70">{t('admRevenue')}</p>
              <p className="mt-3 text-4xl leading-none text-brand-lime md:text-5xl" dir="ltr" style={{ textAlign: 'start' }}>
                <PriceText value={formatPrice(Number(data.totalRevenue), locale)} />
              </p>
              <svg aria-hidden="true" viewBox="0 0 200 60" className="pointer-events-none absolute -bottom-2 end-0 w-48 text-brand-lime/20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M0 50 C40 48 70 30 110 24 C150 18 175 8 200 2" />
                <path d="M30 58 C70 54 110 44 150 36 C170 32 185 26 200 20" opacity="0.6" />
              </svg>
            </section>

            <Panel title={t('admOrdersByStatus')}>
              {statusTotal ? (
                <>
                  <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={orderKinds.map((k) => `${t(STATUS.order[k].label)}: ${statuses[k]}`).join('، ')}>
                    {orderKinds.map((k) => <span key={k} className={BAR[STATUS.order[k].tone]} style={{ width: `${(statuses[k] / statusTotal) * 100}%` }} />)}
                  </div>
                  <ul className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    {orderKinds.map((k) => (
                      <li key={k} className="flex items-center justify-between gap-3 text-sm">
                        <span className="inline-flex items-center gap-2 text-brand-ink/80">
                          <span className={`h-2.5 w-2.5 rounded-full ${BAR[STATUS.order[k].tone]}`} aria-hidden="true" />
                          {t(STATUS.order[k].label)}
                        </span>
                        <span className="font-extrabold text-brand-ink" dir="ltr">{num(statuses[k])}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="mt-3 text-muted">{t('admEmpty')}</p>
              )}
            </Panel>
          </div>

          <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpis.map((k) => (
              <li key={k.label} className="rounded-2xl border border-border bg-card p-4">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-slate-100 text-brand-ink">{k.icon}</span>
                <p className="mt-3 text-2xl font-extrabold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{k.value}</p>
                <p className="mt-0.5 text-sm text-muted">{t(k.label)}</p>
              </li>
            ))}
          </ul>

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
        </>
      ) : null}
    </div>
  );
}
