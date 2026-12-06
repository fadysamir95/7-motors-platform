'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useLocale } from '@/components/LocaleProvider';
import { formatDateTime, formatPrice } from '@/lib/format';
import { Skeleton } from '@/components/ui/Feedback';
import { CalendarIcon } from '@/components/ui/Icons';
import { StatusBadge } from '@/components/admin/kit';
import { VehiclesIcon as CarIcon, InboxIcon, OrdersIcon, PackageIcon, TagIcon } from '@/components/admin/AdminIcons';
import type { TranslationKey } from '@/lib/i18n';
import { DashCard, EmptyNote, ErrorNote, timeAgo } from './parts';
import type { AuditEntry, Loaded, RecentBooking, RecentOrder } from './types';

const rowGrid = 'grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-3 py-3 md:grid-cols-[1.1fr_1.3fr_1fr_1fr_1.2fr]';

function ListSkeleton() {
  return (
    <div className="space-y-2" aria-busy="true">
      {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 rounded-lg" />)}
    </div>
  );
}

/** The latest orders and, for staff who may see them, the latest bookings: two tabs when both are allowed. */
export function RecentTabs({ orders, bookings, onRetry, className = '' }: { orders: Loaded<RecentOrder[]> | null | false; bookings: Loaded<RecentBooking[]> | null | false; onRetry: () => void; className?: string }) {
  const { t, locale } = useLocale();
  const [picked, setPicked] = useState<'orders' | 'bookings'>('orders');
  const tab: 'orders' | 'bookings' = orders === false ? 'bookings' : bookings === false ? 'orders' : picked;
  const state = tab === 'orders' ? orders : bookings;
  const loaded = state === null || state === false ? null : state;
  const loading = state === null;
  const failed = Boolean(loaded?.failed);
  const items = loaded?.data ?? [];
  const href = tab === 'orders' ? '/admin/orders' : '/admin/bookings?scope=all';

  const tabs = (
    <div role="tablist" className="inline-flex overflow-hidden rounded-lg border border-border text-sm font-extrabold">
      {([['orders', orders, 'dbxRecentOrders'], ['bookings', bookings, 'dbxRecentBookings']] as [typeof tab, unknown, TranslationKey][])
        .filter(([, s]) => s !== false)
        .map(([id, , label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setPicked(id)} className={`h-9 px-3.5 transition focus-visible:outline-2 focus-visible:outline-brand-ink ${tab === id ? 'bg-brand-ink text-brand-bone' : 'bg-card text-brand-ink/70 hover:text-brand-ink'}`}>
            {t(label)}
          </button>
        ))}
    </div>
  );

  return (
    <DashCard title={t(tab === 'orders' ? 'dbxRecentOrders' : 'dbxRecentBookings')} icon={tab === 'orders' ? <OrdersIcon width={16} height={16} /> : <CalendarIcon width={16} height={16} />} href={href} linkLabel={t('dbxViewAll')} aside={orders !== false && bookings !== false ? tabs : undefined} className={className}>
      {loading ? <ListSkeleton /> : failed ? <ErrorNote message={t('admLoadError')} retryLabel={t('hsRetry')} onRetry={onRetry} /> : items.length === 0 ? (
        <EmptyNote icon={tab === 'orders' ? <OrdersIcon /> : <CalendarIcon />} title={t(tab === 'orders' ? 'dbxEmptyOrders' : 'dbxEmptyBookings')} hint={t(tab === 'orders' ? 'dbxEmptyOrdersHint' : 'dbxEmptyBookingsHint')} />
      ) : (
        <div role="tabpanel">
          <div className={`${rowGrid} hidden text-xs font-bold text-muted md:grid`} aria-hidden="true">
            <span>{t(tab === 'orders' ? 'dbxColOrder' : 'dbxColBooking')}</span><span>{t('dbxColCustomer')}</span><span>{t(tab === 'orders' ? 'dbxColTotal' : 'dbxColAppointment')}</span><span>{t('dbxColStatus')}</span><span>{t('dbxColDate')}</span>
          </div>
          <ul className="divide-y divide-border">
            {tab === 'orders'
              ? (items as RecentOrder[]).map((o) => (
                  <li key={o.id} className={rowGrid}>
                    <Link href="/admin/orders" className="font-extrabold text-brand-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>#{o.orderNumber}</Link>
                    <span className="order-3 col-span-2 truncate text-sm text-brand-ink/80 md:order-none md:col-span-1">{o.guestName || o.customer?.fullName || '—'}</span>
                    <span className="order-4 text-sm font-bold text-brand-ink md:order-none" dir="ltr" style={{ textAlign: 'start' }}>{formatPrice(Number(o.total), locale)}</span>
                    <span className="order-2 justify-self-end md:order-none md:justify-self-start"><StatusBadge kind="order" status={o.status} /></span>
                    <span className="order-5 justify-self-end text-xs text-muted md:order-none md:justify-self-start">{formatDateTime(o.createdAt, locale)}</span>
                  </li>
                ))
              : (items as RecentBooking[]).map((b) => (
                  <li key={b.id} className={rowGrid}>
                    <Link href="/admin/bookings?scope=all" className="font-extrabold text-brand-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>#{b.bookingRef}</Link>
                    <span className="order-3 col-span-2 truncate text-sm text-brand-ink/80 md:order-none md:col-span-1">{b.fullName}</span>
                    <span className="order-4 text-sm font-bold text-brand-ink md:order-none" dir="ltr" style={{ textAlign: 'start' }}>{formatDateTime(b.date, locale, false)} · {b.startTime}</span>
                    <span className="order-2 justify-self-end md:order-none md:justify-self-start"><StatusBadge kind="booking" status={b.status} /></span>
                    <span className="order-5 justify-self-end text-xs text-muted md:order-none md:justify-self-start">{formatDateTime(b.createdAt, locale)}</span>
                  </li>
                ))}
          </ul>
        </div>
      )}
    </DashCard>
  );
}

type Kind = 'part' | 'order' | 'booking' | 'listing' | 'vehicle' | 'request';
const ACTIVITY: { test: RegExp; label: TranslationKey; kind: Kind }[] = [
  { test: /^POST \/products$/, label: 'dbxActPartAdded', kind: 'part' },
  { test: /^PATCH \/products\/:id$/, label: 'dbxActPartEdited', kind: 'part' },
  { test: /^DELETE \/products\/:id$|^product\.delete$/, label: 'dbxActPartDeleted', kind: 'part' },
  { test: /^POST \/inventory\/:productId\/adjust$/, label: 'dbxActStock', kind: 'part' },
  { test: /^PATCH \/orders\/:id\/status$/, label: 'dbxActOrderStatus', kind: 'order' },
  { test: /^POST \/orders\/:id\/payment$/, label: 'dbxActOrderPayment', kind: 'order' },
  { test: /^PATCH \/orders\/:id\/shipping$/, label: 'dbxActOrderShipping', kind: 'order' },
  { test: /^POST \/bookings\/:id\/complete$/, label: 'dbxActBookingDone', kind: 'booking' },
  { test: /^PATCH \/bookings\/:id\/status$/, label: 'dbxActBookingStatus', kind: 'booking' },
  { test: /^PATCH \/marketplace\/admin\/listings\/:id\/status$/, label: 'dbxActListingStatus', kind: 'listing' },
  { test: /^PATCH \/marketplace\/admin\/listings\/:id\/extend$/, label: 'dbxActListingExtended', kind: 'listing' },
  { test: /^DELETE \/marketplace\/admin\/listings\/:id$/, label: 'dbxActListingDeleted', kind: 'listing' },
  { test: /^POST \/vehicles$/, label: 'dbxActVehicleAdded', kind: 'vehicle' },
  { test: /^PATCH \/vehicles\/:id$/, label: 'dbxActVehicleEdited', kind: 'vehicle' },
  { test: /^PATCH \/wholesale\/requests\/:id\/status$/, label: 'dbxActRequest', kind: 'request' },
];
const ACTIVITY_ICON: Record<Kind, React.ReactNode> = {
  part: <PackageIcon width={18} height={18} />, order: <OrdersIcon width={18} height={18} />, booking: <CalendarIcon width={18} height={18} />,
  listing: <TagIcon width={18} height={18} />, vehicle: <CarIcon width={18} height={18} />, request: <InboxIcon width={18} height={18} />,
};
export const SHOWN_ACTIVITY = 6;

/**
 * What the team changed lately, from the existing audit log (administrators only): each known write becomes one sentence;
 * log lines that are not a staff change worth reading (sign-ins, cart calls, previews, refusals) are skipped.
 */
export function ActivityFeed({ state, onRetry }: { state: Loaded<AuditEntry[]> | null; onRetry: () => void }) {
  const { t, locale } = useLocale();
  const items = (state?.data ?? [])
    .map((e) => ({ e, rule: ACTIVITY.find((a) => a.test.test(e.action)) }))
    .filter((x): x is { e: AuditEntry; rule: (typeof ACTIVITY)[number] } => Boolean(x.rule))
    .slice(0, SHOWN_ACTIVITY);
  return (
    <DashCard title={t('dbxActivity')} icon={<InboxIcon width={16} height={16} />}>
      {state === null ? <ListSkeleton /> : state.failed ? <ErrorNote message={t('admLoadError')} retryLabel={t('hsRetry')} onRetry={onRetry} /> : items.length === 0 ? (
        <EmptyNote icon={<InboxIcon />} title={t('dbxEmptyActivity')} hint={t('dbxEmptyActivityHint')} />
      ) : (
        <ul className="divide-y divide-border">
          {items.map(({ e, rule }) => (
            <li key={e.id} className="flex items-center gap-3 py-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-lime/25 text-brand-ink" aria-hidden="true">{ACTIVITY_ICON[rule.kind]}</span>
              <p className="min-w-0 flex-1 text-sm font-bold text-brand-ink">{t(rule.label)}</p>
              <time dateTime={e.createdAt} className="shrink-0 text-xs text-muted">{timeAgo(e.createdAt, locale)}</time>
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}
