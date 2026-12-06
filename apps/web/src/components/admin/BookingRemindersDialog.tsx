'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiPost } from '@/lib/api';
import { STATUS } from '@/lib/admin-status';
import { reminderMessage } from '@/lib/booking-messages';
import { formatDateTime } from '@/lib/format';
import { whatsappNumber } from '@/lib/order-messages';
import { bookingTrackUrl } from '@/lib/site-url';
import { showToast } from '@/lib/toast';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';

type Reminder = {
  id: string;
  bookingRef: string;
  fullName: string;
  phone: string;
  date: string;
  startTime: string;
  status: string;
  model: string | null;
  services: { slug: string; translations?: { locale: string; name: string }[] }[];
  remindedAt: string | null;
  remindedBy: string | null;
};

/**
 * Tomorrow's bookings, earliest first, each with a button that opens WhatsApp with the reminder typed. Opening it marks the
 * booking "reminded" once (so the team does not remind twice); nothing is sent by the site. Mount it only while open.
 */
export default function BookingRemindersDialog({ onClose, onCount }: { onClose: () => void; onCount: (left: number) => void }) {
  const { t, locale } = useLocale();
  const [items, setItems] = useState<Reminder[] | null>(null);
  const [failed, setFailed] = useState(false);

  const fetchItems = useCallback(
    () =>
      apiGet<{ items: Reminder[] }>('/bookings/reminders')
        .then((d) => {
          setItems(d.items);
          setFailed(false);
          onCount(d.items.filter((i) => !i.remindedAt).length);
        })
        .catch(() => setFailed(true)),
    [onCount],
  );

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const serviceName = (s: Reminder['services'][number]) => s.translations?.find((x) => x.locale === locale)?.name ?? s.translations?.[0]?.name ?? s.slug;

  // The link opens WhatsApp itself; this only records that it was opened (once per booking, ignored when already marked).
  const mark = (r: Reminder) => {
    if (r.remindedAt) return;
    apiPost(`/bookings/${r.id}/reminded`)
      .then(() => fetchItems())
      .catch(() => showToast({ message: t('bkrMarkFailed'), tone: 'error' }));
  };

  return (
    <Modal title={t('bkrTitle')} size="lg" onClose={onClose}>
      <div className="space-y-4 px-6 py-5">
        <p className="text-sm text-muted">{t('bkrSub')}</p>
        {!items && !failed ? (
          <div className="grid place-items-center py-10"><CarLoader size="md" /></div>
        ) : failed ? (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {t('bkrLoadFailed')} <button type="button" onClick={() => void fetchItems()} className="underline">{t('bkwRetry')}</button>
          </p>
        ) : items && items.length === 0 ? (
          <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm font-semibold text-muted">{t('bkrEmpty')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {items?.map((r) => {
              const number = whatsappNumber(r.phone);
              const services = r.services.map(serviceName);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-bold text-brand-ink">
                      <span dir="ltr">{r.startTime}</span> · <bdi>{r.fullName}</bdi>
                    </p>
                    <p className="text-xs text-muted">
                      {[r.model, services.join('، '), STATUS.booking[r.status] ? t(STATUS.booking[r.status].label) : r.status].filter(Boolean).join(' · ')}
                    </p>
                    <p className="text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{r.phone}</p>
                    {r.remindedAt ? <p className="mt-1 text-xs font-semibold text-green-700">{t('bkrDone').replace('{who}', r.remindedBy ?? '—').replace('{when}', formatDateTime(r.remindedAt, locale))}</p> : null}
                  </div>
                  {number ? (
                    <a
                      href={whatsappLink(reminderMessage(r, { services, trackUrl: bookingTrackUrl(r.bookingRef) }), number)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => mark(r)}
                      className={`inline-flex h-10 shrink-0 items-center rounded-lg px-4 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${r.remindedAt ? 'border border-border text-brand-ink hover:bg-brand-ink/5' : 'bg-brand-ink text-brand-bone hover:bg-brand-ink/90'}`}
                    >
                      {r.remindedAt ? t('bkrAgain') : t('bkrRemind')}
                    </a>
                  ) : (
                    <span className="shrink-0 text-xs font-semibold text-amber-700">{t('bkrBadPhone')}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
