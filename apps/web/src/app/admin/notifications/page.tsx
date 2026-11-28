'use client';
import { useState } from 'react';
import { apiPatch } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import { ListState, PageHeader } from '@/components/admin/kit';
import { BoxIcon, CalendarIcon, CarIcon, CartIcon, CheckIcon, ClipboardIcon, ListIcon } from '@/components/ui/Icons';

type Notification = { id: string; type: string; title: string; body: string; isRead: boolean; createdAt: string };

const ICON: Record<string, React.ReactNode> = {
  BOOKING_CREATED: <CalendarIcon width={20} height={20} />,
  ORDER_CREATED: <CartIcon width={20} height={20} />,
  WHOLESALE_REQUEST: <ListIcon width={20} height={20} />,
  CAR_LISTING_SUBMITTED: <CarIcon width={20} height={20} />,
  LOW_STOCK: <BoxIcon width={20} height={20} />,
  SYSTEM: <ClipboardIcon width={20} height={20} />,
};

export default function AdminNotificationsPage() {
  const { t, locale } = useLocale();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useAdminList<Notification>('/notifications', {});
  const [busy, setBusy] = useState<string | null>(null);

  const markRead = async (n: Notification) => {
    if (busy) return;
    setBusy(n.id);
    list.update(n.id, { isRead: true });
    try {
      await apiPatch(`/notifications/${n.id}/read`);
    } catch {
      list.update(n.id, { isRead: false });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const unread = list.items.filter((n) => !n.isRead).length;
  const shown = unreadOnly ? list.items.filter((n) => !n.isRead) : list.items;

  return (
    <div className="container-xl max-w-4xl py-6 md:py-8">
      <PageHeader title={t('admNotificationsTitle')} subtitle={t('admNotificationsSub')} />
      <div role="tablist" className="mt-5 inline-flex rounded-xl bg-slate-200 p-1 text-sm font-bold">
        {[{ on: false, label: t('admAll') }, { on: true, label: `${t('admUnread')} (${unread})` }].map((tab) => (
          <button key={String(tab.on)} type="button" role="tab" aria-selected={unreadOnly === tab.on} onClick={() => setUnreadOnly(tab.on)} className={`rounded-lg px-4 py-2 transition focus-visible:outline-2 focus-visible:outline-brand-ink ${unreadOnly === tab.on ? 'bg-card text-brand-ink shadow-sm' : 'text-brand-ink/60 hover:text-brand-ink'}`}>
            {tab.label}
          </button>
        ))}
      </div>
      <ListState loading={list.loading} failed={list.failed} empty={shown.length === 0} onRetry={list.reload} rows={4}>
        <ul className="mt-4 space-y-2.5">
          {shown.map((n) => (
            <li key={n.id} className={`flex items-start gap-3.5 rounded-2xl border p-4 transition ${n.isRead ? 'border-border bg-card' : 'border-brand-ink/25 bg-card shadow-sm'}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${n.isRead ? 'bg-slate-100 text-brand-ink/60' : 'bg-brand-ink text-brand-lime'}`}>{ICON[n.type] ?? ICON.SYSTEM}</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className={`font-bold ${n.isRead ? 'text-brand-ink/70' : 'text-brand-ink'}`}>{n.title}</h2>
                  {!n.isRead ? <span className="h-2 w-2 rounded-full bg-brand-lime-dark" aria-label={t('admUnread')} /> : null}
                </div>
                <p className="mt-0.5 text-sm text-muted">{n.body}</p>
                <p className="mt-1 text-xs text-muted">{formatDateTime(n.createdAt, locale)}</p>
              </div>
              {!n.isRead ? (
                <button type="button" onClick={() => void markRead(n)} disabled={busy === n.id} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm font-bold text-brand-ink transition hover:border-brand-ink focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-60">
                  <CheckIcon width={14} height={14} strokeWidth={3} />{t('admMarkRead')}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </ListState>
    </div>
  );
}
