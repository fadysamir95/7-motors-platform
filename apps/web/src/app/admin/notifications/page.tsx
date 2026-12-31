'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiPatch } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import { ListState, PageHeader } from '@/components/admin/kit';
import ExportButton from '@/components/admin/ExportButton';
import { Button } from '@/components/ui/Button';
import { newAudioContext, playSound, REQUEST_KINDS, requestKind, type RequestKind } from '@/lib/request-alerts';
import { BoxIcon, CalendarIcon, CarIcon, CartIcon, CheckIcon, ClipboardIcon, ListIcon } from '@/components/ui/Icons';

type Notification = { id: string; type: string; title: string; body: string; isRead: boolean; createdAt: string; data?: { kind?: string } | null };

/** Where an alert leads: the page of its kind of request, or the low-stock parts. */
const targetOf = (n: Notification): string | null => {
  const kind = requestKind(n);
  if (kind) return REQUEST_KINDS[kind].href;
  return n.type === 'LOW_STOCK' ? '/admin/products?lowStock=1' : null;
};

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
    <details className="mt-4 rounded-2xl border border-border bg-card p-4">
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

  return (
    <div className="container-xl max-w-4xl py-6 md:py-8">
      <PageHeader
        title={t('admNotificationsTitle')}
        subtitle={t('admNotificationsSub')}
        actions={
          <div className="flex flex-wrap gap-2">
          <Button onClick={() => void markAll()} disabled={markingAll || list.loading || unread === 0}>{t('ntfMarkAll')}</Button>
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
          </div>
        }
      />
      <SoundSamples />
      <div role="group" aria-label={t('admType')} className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {CATEGORIES.map((c) => (
          <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => setCategory(c.id)} className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${category === c.id ? 'border-brand-ink bg-brand-ink text-white' : 'border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`}>
            {t(c.label)}
            {unreadIn(c.id) ? <span className="rounded-full bg-brand-lime px-2 text-xs font-extrabold text-brand-ink">{unreadIn(c.id)}</span> : null}
          </button>
        ))}
      </div>
      <div role="tablist" className="mt-5 inline-flex rounded-xl bg-slate-200 p-1 text-sm font-bold">
        {[{ on: false, label: t('admAll') }, { on: true, label: `${t('admUnread')} (${unread})` }].map((tab) => (
          <button key={String(tab.on)} type="button" role="tab" aria-selected={unreadOnly === tab.on} onClick={() => setUnreadOnly(tab.on)} className={`rounded-lg px-4 py-2 transition focus-visible:outline-2 focus-visible:outline-brand-ink ${unreadOnly === tab.on ? 'bg-card text-brand-ink shadow-sm' : 'text-brand-ink/60 hover:text-brand-ink'}`}>
            {tab.label}
          </button>
        ))}
      </div>
      <ListState loading={list.loading} failed={list.failed} empty={shown.length === 0} onRetry={list.reload} rows={4}>
        {groups.map((group) => (
        <section key={group.label} className="mt-5">
        <h2 className="text-sm font-extrabold text-muted">{t(group.label)}</h2>
        <ul className="mt-2 space-y-2.5">
          {group.items.map((n) => (
            <li key={n.id} className={`flex items-start gap-3.5 rounded-2xl border p-4 transition ${n.isRead ? 'border-border bg-card' : 'border-brand-ink/25 bg-card shadow-sm'}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${n.isRead ? 'bg-slate-100 text-brand-ink/60' : 'bg-brand-ink text-brand-lime'}`}>{ICON[n.type] ?? ICON.SYSTEM}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className={`font-bold ${n.isRead ? 'text-brand-ink/70' : 'text-brand-ink'}`}>{titleOf(n)}</h3>
                  {!n.isRead ? <span className="h-2 w-2 rounded-full bg-brand-lime-dark" aria-label={t('admUnread')} /> : null}
                </div>
                <p className="mt-0.5 text-sm text-muted">{bodyOf(n)}</p>
                <p className="mt-1 text-xs text-muted">{formatDateTime(n.createdAt, locale)}</p>
              </div>
              {targetOf(n) ? (
                <Link href={targetOf(n)!} onClick={() => { if (!n.isRead) void markRead(n); }} className="inline-flex shrink-0 items-center rounded-lg bg-brand-ink px-3 py-2 text-sm font-bold text-brand-bone transition hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                  {t('ntfOpen')}
                </Link>
              ) : null}
              {!n.isRead ? (
                <button type="button" onClick={() => void markRead(n)} disabled={busy === n.id} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-bold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-60">
                  <CheckIcon width={14} height={14} strokeWidth={3} />{t('admMarkRead')}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        </section>
        ))}
      </ListState>
    </div>
  );
}
