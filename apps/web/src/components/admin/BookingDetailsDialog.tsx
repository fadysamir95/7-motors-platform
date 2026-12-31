'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { showToast } from '@/lib/toast';
import { useBookingActions, type ActionResult, type BookingAction } from '@/lib/booking-actions';
import { useLocale } from '@/components/LocaleProvider';
import ConfirmWhatsAppButton from '@/components/admin/ConfirmWhatsAppButton';
import DoneWhatsAppButton from '@/components/admin/DoneWhatsAppButton';
import WhatsAppConfirmedBadge from '@/components/admin/WhatsAppConfirmedBadge';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/admin/kit';

export type BookingDetails = {
  id: string;
  bookingRef: string;
  status: string;
  fullName: string;
  phone: string;
  licenseNumber: string;
  vehicleYear?: number | null;
  notes?: string | null;
  date: string;
  startTime: string;
  endTime?: string;
  createdAt: string;
  completedAt?: string | null;
  completedBy?: string | null;
  whatsappConfirmedAt?: string | null;
  whatsappConfirmedBy?: string | null;
  model?: { name: string } | null;
  order?: { id: string; orderNumber: string } | null;
  services: { serviceType: { slug: string; translations?: { locale: string; name: string }[] } }[];
  statusHistory?: { id: string; status: string; note?: string | null; createdAt: string }[];
};

export const isActiveBooking = (status: string) => status === 'PENDING_CONFIRMATION' || status === 'CONFIRMED' || status === 'RESCHEDULED';

/** One booking in full, with the same complete / confirm / cancel actions as the list. */
export default function BookingDetailsDialog({ bookingId, onClose, onChanged, onWhatsApp }: { bookingId: string; onClose: () => void; onChanged?: (r: ActionResult) => void; onWhatsApp?: () => void }) {
  const { t, locale } = useLocale();
  const [booking, setBooking] = useState<BookingDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [askCancel, setAskCancel] = useState(false);
  const [askComplete, setAskComplete] = useState(false);
  const actions = useBookingActions();

  useEffect(() => {
    let alive = true;
    apiGet(`/bookings/${bookingId}`)
      .then((b) => alive && setBooking(b))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [bookingId]);

  const reload = () => apiGet(`/bookings/${bookingId}`).then(setBooking).catch(() => undefined);

  const act = async (action: BookingAction) => {
    const r = await actions.run(bookingId, action);
    if (!r) return;
    if (typeof r === 'string') {
      // A 409 means someone else already changed it: show the real state.
      if (r === 'conflict') void reload();
      return;
    }
    setAskCancel(false);
    setAskComplete(false);
    showToast({ message: t(action === 'complete' ? 'bkwDoneToast' : action === 'confirm' ? 'bkwConfirmedToast' : 'bkwCancelledToast') });
    onChanged?.(r);
    void reload();
  };

  const serviceName = (s: BookingDetails['services'][number]) =>
    s.serviceType.slug === 'general-maintenance' ? t('bkOther') : s.serviceType.translations?.find((x) => x.locale === locale)?.name ?? s.serviceType.translations?.[0]?.name ?? s.serviceType.slug;
  const failure = actions.failures[bookingId];
  const working = actions.busy === bookingId;

  return (
    <Modal title={booking ? `${t('admRef')} ${booking.bookingRef}` : t('bkwDetails')} onClose={onClose}>
      {failed ? (
        <p role="alert" className="px-6 py-10 text-center font-semibold text-red-800">{t('admLoadError')}</p>
      ) : !booking ? (
        <div className="grid place-items-center py-16"><CarLoader label={t('loadingLabel')} /></div>
      ) : (
        <div className="space-y-5 px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="booking" status={booking.status} />
            <WhatsAppConfirmedBadge at={booking.whatsappConfirmedAt} by={booking.whatsappConfirmedBy} />
            <span className="text-sm font-semibold text-brand-ink">{formatDateTime(booking.date, locale, false)} · <span dir="ltr">{booking.startTime}</span></span>
          </div>
          {booking.status === 'COMPLETED' && booking.completedAt ? (
            <p className="rounded-xl bg-green-50 px-4 py-3 text-sm font-semibold text-green-900">
              {booking.completedBy ? `${t('bkwDoneBy').replace('{name}', booking.completedBy)} ` : ''}
              {t('bkwDoneAt').replace('{time}', formatDateTime(booking.completedAt, locale))}
            </p>
          ) : null}

          <dl className="grid gap-3 rounded-2xl bg-slate-100 p-4 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">{t('admCustomer')}</dt><dd className="font-bold text-brand-ink">{booking.fullName}</dd></div>
            <div><dt className="text-muted">{t('admPhone')}</dt><dd className="font-bold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{booking.phone}</dd></div>
            <div><dt className="text-muted">{t('bkwLicense')}</dt><dd className="font-bold text-brand-ink">{booking.licenseNumber || '—'}</dd></div>
            <div><dt className="text-muted">{t('admVehicle')}</dt><dd className="font-bold text-brand-ink">{[booking.model?.name, booking.vehicleYear].filter(Boolean).join(' · ') || '—'}</dd></div>
            <div className="sm:col-span-2"><dt className="text-muted">{t('admServices')}</dt><dd className="font-bold text-brand-ink">{booking.services.map(serviceName).join('، ') || '—'}</dd></div>
            {booking.notes ? <div className="sm:col-span-2"><dt className="text-muted">{t('admNotes')}</dt><dd className="font-semibold text-brand-ink">{booking.notes}</dd></div> : null}
            {booking.order ? <div className="sm:col-span-2"><dt className="text-muted">{t('bkwOrderLink')}</dt><dd className="font-bold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{booking.order.orderNumber}</dd></div> : null}
          </dl>

          <div>
            <h3 className="text-sm font-extrabold text-brand-ink">{t('admHistory')}</h3>
            {booking.statusHistory?.length ? (
              <ol className="mt-2 space-y-1.5 text-sm">
                {booking.statusHistory.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-2">
                    <StatusBadge kind="booking" status={h.status} />
                    <span className="text-muted">{formatDateTime(h.createdAt, locale)}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-1 text-sm text-muted">{t('bkwNoHistory')}</p>}
          </div>

          {failure ? (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{t(failure === 'conflict' ? 'bkwConflict' : 'bkwFailed')}</p>
          ) : null}

          {booking.status === 'COMPLETED' ? (
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <DoneWhatsAppButton booking={booking} services={booking.services.map(serviceName)} />
            </div>
          ) : null}

          {isActiveBooking(booking.status) ? (
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              <Button disabled={working} onClick={() => (askComplete ? void act('complete') : setAskComplete(true))}>{askComplete ? t('bkwCompleteAsk') : t('bkwComplete')}</Button>
              {booking.status === 'PENDING_CONFIRMATION' ? <Button variant="outline" disabled={working} onClick={() => void act('confirm')}>{t('bkwConfirmBtn')}</Button> : null}
              <ConfirmWhatsAppButton bookingId={booking.id} onMarked={() => { void reload(); onWhatsApp?.(); }} booking={booking} phone={booking.phone} services={booking.services.map(serviceName)} />
              <Button variant="outline" disabled={working} onClick={() => (askCancel ? void act('cancel') : setAskCancel(true))}>{askCancel ? t('bkwCancelAsk') : t('bkwCancelBtn')}</Button>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
