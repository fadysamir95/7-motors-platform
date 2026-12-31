'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiPatch } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import { ListState, PageHeader } from '@/components/admin/kit';
import { BellIcon } from '@/components/admin/AdminIcons';
import ExportButton from '@/components/admin/ExportButton';
import { Button } from '@/components/ui/Button';
import { alertHref, newAudioContext, playSound, REQUEST_KINDS, requestKind, type RequestKind } from '@/lib/request-alerts';
import { ArrowIcon, BoxIcon, CalendarIcon, CarIcon, CartIcon, CheckIcon, ClipboardIcon, ListIcon, SearchIcon } from '@/components/ui/Icons';

type Notification = { id: string; type: string; title: string; body: string; isRead: boolean; createdAt: string; data?: { kind?: string; orderId?: string; bookingRef?: string; listingId?: string; requestId?: string; sku?: string } | null };

/** Lets staff hear which sound belongs to which request. */
function SoundSamples() {
  const { t } = useLocale();
  const ctx = useRef<AudioContext | null>(null);
  const play = (kind: RequestKind) => {
    ctx.current ??= newAudioContext();
    if (!ctx.current) return;
    void ctx.current.resume().catch(() => undefined);
    playSound(ctx.current, kind);
  };
  return (
    <details className="mt-6 rounded-2xl border border-border bg-card p-4">
      <summary className="cursor-pointer text-sm font-extrabold text-brand-ink">{t('rqSounds')}</summary>
      <div className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(REQUEST_KINDS) as RequestKind[]).map((kind) => (
          <Button key={kind} variant="outline" size="sm" onClick={() => play(kind)}>{t(REQUEST_KINDS[kind].label)}</Button>
        ))}
      </div>
    </details>
  );
}

const ICON: Record<string, React.ReactNode> = {
  BOOKING_CREATED: <CalendarIcon width={20} height={20} />,
  ORDER_CREATED: <CartIcon width={20} height={20} />,
  WHOLESALE_REQUEST: <ListIcon width={20} height={20} />,
  CAR_LISTING_SUBMITTED: <CarIcon width={20} height={20} />,
  LOW_STOCK: <BoxIcon width={20} height={20} />,
  SYSTEM: <ClipboardIcon width={20} height={20} />,
};

/** Customer requests share one type, so their icon follows the kind of request. */
const KIND_ICON: Partial<Record<RequestKind, React.ReactNode>> = {
  contract: <ClipboardIcon width={20} height={20} />,
  parts: <SearchIcon width={20} height={20} />,
  stock: <BoxIcon width={20} height={20} />,
  car: <CarIcon width={20} height={20} />,
};

/** Stock and system notices ask for attention in a different way from a customer waiting. */
const WARNING_TYPES = ['LOW_STOCK', 'SYSTEM'];

/** "5 minutes ago" for the last day, the date and time before that. */
function when(iso: string, locale: 'ar' | 'en'): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (minutes <= -24 * 60) return formatDateTime(iso, locale);
  const relative = new Intl.RelativeTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { numeric: 'auto' });
  return minutes > -60 ? relative.format(Math.min(minutes, 0), 'minute') : relative.format(Math.round(minutes / 60), 'hour');
}

/** The filter chips. Low stock and system notices are not requests from customers. */
const CATEGORIES = [
  { id: 'all', label: 'admAll', types: null },
  { id: 'orders', label: 'ntfCatOrders', types: ['ORDER_CREATED'] },
  { id: 'bookings', label: 'ntfCatBookings', types: ['BOOKING_CREATED'] },
  { id: 'listings', label: 'ntfCatListings', types: ['CAR_LISTING_SUBMITTED'] },
  { id: 'requests', label: 'ntfCatRequests', types: ['WHOLESALE_REQUEST'] },
  { id: 'system', label: 'ntfCatSystem', types: ['LOW_STOCK', 'SYSTEM'] },
] as const;

const cairoDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

/** Which day group an alert belongs to, by the workshop's calendar. */
function dayGroup(iso: string): 'ntfToday' | 'ntfYesterday' | 'ntfOlder' {
  const day = cairoDay(new Date(iso));
  if (day === cairoDay(new Date())) return 'ntfToday';
  return day === cairoDay(new Date(Date.now() - 86_400_000)) ? 'ntfYesterday' : 'ntfOlder';
}

export default function AdminNotificationsPage() {
  const { t, locale } = useLocale();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useAdminList<Notification>('/notifications', {});
  const [busy, setBusy] = useState<string | null>(null);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]['id']>('all');
  const [markingAll, setMarkingAll] = useState(false);

  // New alerts appear without reloading the page.
  const refresh = useRef(list.refresh);
  useEffect(() => {
    refresh.current = list.refresh;
  });
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === 'visible') void refresh.current();
    };
    const timer = window.setInterval(update, 30_000);
    window.addEventListener('notifications:changed', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('notifications:changed', update);
    };
  }, []);

  const markAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      await apiPatch('/notifications/read-all');
      showToast({ message: t('ntfAllRead') });
      window.dispatchEvent(new Event('notifications:changed'));
    } catch {
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setMarkingAll(false);
    }
  };

  const markRead = async (n: Notification) => {
    if (busy) return;
    setBusy(n.id);
    list.update(n.id, { isRead: true });
    try {
      await apiPatch(`/notifications/${n.id}/read`);
      window.dispatchEvent(new Event('notifications:changed')); // the header bell recounts
    } catch {
      list.update(n.id, { isRead: false });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  // The text stored with an alert is English; the title and the wording of the body follow the page language.
  const titleOf = (n: Notification): string => {
    switch (n.type) {
      case 'BOOKING_CREATED': return t('ntfBooking');
      case 'ORDER_CREATED': return t('ntfOrder');
      case 'WHOLESALE_REQUEST': return t(REQUEST_KINDS[requestKind(n) ?? 'wholesale'].label);
      case 'CAR_LISTING_SUBMITTED': return t('ntfListing');
      case 'LOW_STOCK': return t('ntfLowStock');
      default:
        if (n.title === 'Unpaid orders cancelled') return t('ntfExpired');
        if (n.title === 'Refund required') return t('ntfRefund');
        return n.title;
    }
  };
  const bodyOf = (n: Notification): string => {
    const left = n.type === 'LOW_STOCK' ? /^(.+): (\d+) left$/.exec(n.body) : null;
    if (left) return t('ntfLeft').replace('{sku}', left[1]).replace('{n}', left[2]);
    // System notices are stored in English; show the two the API writes in the page language.
    const expired = n.type === 'SYSTEM' ? /^(\d+) unpaid order\(s\) were cancelled/.exec(n.body) : null;
    if (expired) return t('ntfExpiredBody').replace('{n}', expired[1]);
    const refund = n.type === 'SYSTEM' ? /^(\S+) was (returned|cancelled) after payment$/.exec(n.body) : null;
    if (refund) return t(refund[2] === 'returned' ? 'ntfRefundReturned' : 'ntfRefundCancelled').replace('{order}', refund[1]);
    return n.body.replace(/ EGP$/, ` ${t('ntfEgp')}`);
  };

  const inCategory = (n: Notification, id: string) => {
    const types: readonly string[] | null = CATEGORIES.find((c) => c.id === id)!.types;
    return !types || types.includes(n.type);
  };
  const unreadIn = (id: string) => list.items.filter((n) => !n.isRead && inCategory(n, id)).length;
  const unread = unreadIn('all');
  const shown = list.items.filter((n) => inCategory(n, category) && (!unreadOnly || !n.isRead));
  const groups = (['ntfToday', 'ntfYesterday', 'ntfOlder'] as const)
    .map((label) => ({ label, items: shown.filter((n) => dayGroup(n.createdAt) === label) }))
    .filter((g) => g.items.length);

  const chip = (on: boolean) => `inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-brand-ink ${on ? 'bg-brand-ink text-brand-bone' : 'text-brand-ink/70 hover:bg-brand-ink/5 hover:text-brand-ink'}`;

  return (
    <div className="container-xl max-w-4xl py-6 md:py-8">
      <PageHeader
        title={t('admNotificationsTitle')}
        subtitle={t('admNotificationsSub')}
        actions={
          <>
            <ExportButton<Notification>
              path="/notifications"
              paged={false}
              filename="notifications"
              columns={[
                { header: t('exDate'), value: (n) => n.createdAt.slice(0, 16).replace('T', ' ') },
                { header: t('exTitle'), value: (n) => n.title },
                { header: t('exMessage'), value: (n) => n.body },
                { header: t('exRead'), value: (n) => (n.isRead ? t('exYes') : t('exNo')) },
              ]}
            />
            <Button onClick={() => void markAll()} disabled={markingAll || list.loading || unread === 0}>
              <CheckIcon width={15} height={15} strokeWidth={3} />{t('ntfMarkAll')}
            </Button>
          </>
        }
      />

      <div className="mt-5 rounded-2xl border border-border bg-card p-2">
        <div role="group" aria-label={t('admType')} className="flex gap-1 overflow-x-auto">
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)} className={chip(category === c.id)}>
              {t(c.label)}
              {unreadIn(c.id) ? <span className="rounded-full bg-brand-lime px-1.5 text-xs font-extrabold tabular-nums text-brand-ink">{unreadIn(c.id)}</span> : null}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border px-1 pt-2">
          <p className="text-sm text-muted" aria-live="polite">{list.loading ? '' : unread ? t('ntfWaiting').replace('{n}', String(unread)) : t('ntfCaughtUp')}</p>
          <button type="button" role="switch" aria-checked={unreadOnly} onClick={() => setUnreadOnly(!unreadOnly)} className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-bold text-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink">
            {t('ntfUnreadOnly')}
            <span aria-hidden="true" className={`flex h-6 w-11 items-center rounded-full p-0.5 transition ${unreadOnly ? 'justify-end bg-brand-ink' : 'justify-start bg-slate-300'}`}>
              <span className="h-5 w-5 rounded-full bg-card shadow-sm" />
            </span>
          </button>
        </div>
      </div>

      <ListState loading={list.loading} failed={list.failed} empty={false} onRetry={list.reload} rows={4}>
        {shown.length === 0 ? (
          <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-card px-6 py-12 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-slate-100 text-brand-ink/60"><BellIcon width={26} height={26} /></span>
            <p className="mt-3 text-lg font-extrabold text-brand-ink">{t(unreadOnly ? 'ntfCaughtUp' : 'ntfNone')}</p>
            <p className="mt-1 text-sm text-muted">{t('ntfNoneHint')}</p>
          </div>
        ) : null}
        {groups.map((group) => (
          <section key={group.label} className="mt-6">
            <h2 className="px-1 text-sm font-extrabold text-muted">{t(group.label)}</h2>
            <ul className="mt-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
              {group.items.map((n) => {
                const kind = requestKind(n);
                const target = alertHref(n);
                const warning = WARNING_TYPES.includes(n.type);
                return (
                  <li key={n.id} className={`relative flex items-start gap-3 p-4 transition ${n.isRead ? '' : 'bg-brand-lime/10'} ${target ? 'hover:bg-slate-100' : ''}`}>
                    {!n.isRead ? <span aria-hidden="true" className="absolute inset-y-0 start-0 w-1 bg-brand-lime-dark" /> : null}
                    <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${warning ? 'bg-amber-100 text-amber-900' : n.isRead ? 'bg-slate-100 text-brand-ink/60' : 'bg-brand-ink text-brand-lime'}`}>
                      {(n.type === 'WHOLESALE_REQUEST' && kind ? KIND_ICON[kind] : null) ?? ICON[n.type] ?? ICON.SYSTEM}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className={`font-bold leading-snug ${n.isRead ? 'text-brand-ink/70' : 'text-brand-ink'}`}>
                        {/* The link covers the whole row, so the alert opens from anywhere on it. */}
                        {target ? (
                          <Link href={target} onClick={() => { if (!n.isRead) void markRead(n); }} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-ink">
                            {titleOf(n)}
                          </Link>
                        ) : titleOf(n)}
                        {!n.isRead ? <span className="sr-only"> ({t('admUnread')})</span> : null}
                      </h3>
                      <p className="mt-0.5 break-words text-sm text-brand-ink/70"><bdi>{bodyOf(n)}</bdi></p>
                      <time dateTime={n.createdAt} title={formatDateTime(n.createdAt, locale)} className="mt-1 block text-xs text-muted">{when(n.createdAt, locale)}</time>
                    </div>
                    {!n.isRead ? (
                      <button type="button" onClick={() => void markRead(n)} disabled={busy === n.id} aria-label={t('admMarkRead')} title={t('admMarkRead')} className="relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-border bg-card text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-60">
                        <CheckIcon width={16} height={16} strokeWidth={3} />
                      </button>
                    ) : null}
                    {target ? <ArrowIcon width={18} height={18} className="mt-3 shrink-0 text-brand-ink/40" /> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </ListState>

      <SoundSamples />
    </div>
  );
}
