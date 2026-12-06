'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import { CheckIcon } from '@/components/ui/Icons';
import ForgotNumber from './ForgotNumber';

type TrackedBooking = {
  bookingRef: string;
  status: string;
  date: string;
  startTime: string;
  endTime: string;
  vehicle: { model: string | null; year: number | null };
  services: { slug: string; translations?: { locale: string; name: string }[] }[];
  history: { status: string; createdAt: string }[];
};

const field =
  'mt-1.5 h-12 w-full rounded-xl border border-border bg-card px-4 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** What this browser remembers from the last booking, so the form is usually already filled in. */
function remembered(): { ref: string; phone: string } {
  try {
    const last = JSON.parse(sessionStorage.getItem('lastBooking') || 'null') as { ref?: string } | null;
    const contact = JSON.parse(localStorage.getItem('checkoutContact') || 'null') as { guestPhone?: string } | null;
    return { ref: last?.ref ?? '', phone: contact?.guestPhone ?? '' };
  } catch {
    return { ref: '', phone: '' };
  }
}

/** "Follow my service booking": the reference from the confirmation page plus the phone used when booking. */
export default function BookingTrack({ initialRef }: { initialRef: string }) {
  const { t, locale } = useLocale();
  const [bookingRef, setBookingRef] = useState(initialRef);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [booking, setBooking] = useState<TrackedBooking | null>(null);

  // Filled in after mount (storage is not available while rendering on the server).
  useEffect(() => {
    const saved = remembered();
    Promise.resolve().then(() => {
      setBookingRef((current) => current || saved.ref);
      setPhone((current) => current || saved.phone);
    });
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!bookingRef.trim() || !phone.trim()) {
      setProblem(t('trkBkRequired'));
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      setBooking(await api<TrackedBooking>('/bookings/track', { method: 'POST', body: JSON.stringify({ bookingRef: bookingRef.trim(), phone: phone.trim() }) }));
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setProblem(/"statusCode":429/.test(message) ? t('trkTooMany') : t('trkBkNotFound'));
      setBooking(null);
    } finally {
      setBusy(false);
    }
  };

  const label = (status: string) => (STATUS.booking[status] ? t(STATUS.booking[status].label) : status);
  const serviceName = (s: TrackedBooking['services'][number]) => s.translations?.find((x) => x.locale === locale)?.name ?? s.translations?.[0]?.name ?? s.slug;
  const when = booking
    ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(booking.date))
    : '';

  return (
    <>
      <p className="mt-2 text-muted">{t('trkBkSub')}</p>
      <form onSubmit={submit} noValidate className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div>
          <label htmlFor="trk-bk-ref" className="text-sm font-bold text-brand-ink">{t('bkRef')}</label>
          <input id="trk-bk-ref" dir="ltr" autoComplete="off" autoCapitalize="characters" maxLength={40} placeholder="BK-…" className={`${field} text-start font-mono`} value={bookingRef} onChange={(e) => setBookingRef(e.target.value)} suppressHydrationWarning />
        </div>
        <div>
          <label htmlFor="trk-bk-phone" className="text-sm font-bold text-brand-ink">{t('trkBkPhone')}</label>
          <input id="trk-bk-phone" type="tel" dir="ltr" autoComplete="tel" maxLength={20} className={`${field} text-start`} value={phone} onChange={(e) => setPhone(e.target.value)} suppressHydrationWarning />
        </div>
        {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}
        <button type="submit" disabled={busy} aria-busy={busy} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-70">
          {busy ? (<><CarLoader size="xs" className="[&>svg]:w-9" />{t('trkSearching')}</>) : t('trkSubmit')}
        </button>
      </form>
      <ForgotNumber kind="booking" />

      {booking ? (
        <section aria-live="polite" className="mt-6 space-y-4">
          <div className="rounded-2xl bg-brand-ink p-5 text-brand-bone">
            <p className="text-sm text-brand-bone/70">{t('bkRef')}</p>
            <p className="font-mono text-xl font-extrabold" dir="ltr" style={{ textAlign: 'start' }}>{booking.bookingRef}</p>
            <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-brand-lime px-4 py-1.5 text-sm font-extrabold text-brand-ink">
              <CheckIcon width={14} height={14} strokeWidth={3} />{label(booking.status)}
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-muted">{t('bkWhenLabel')}</dt><dd className="text-end font-semibold text-brand-ink">{when} · <span dir="ltr">{booking.startTime}</span></dd></div>
              {booking.vehicle.model ? <div className="flex justify-between gap-4"><dt className="text-muted">{t('trkBkVehicle')}</dt><dd className="text-end font-semibold text-brand-ink" dir="ltr">{[booking.vehicle.model, booking.vehicle.year].filter(Boolean).join(' ')}</dd></div> : null}
              {booking.services.length ? <div className="flex justify-between gap-4"><dt className="shrink-0 text-muted">{t('bkServices')}</dt><dd className="text-end font-semibold text-brand-ink">{booking.services.map(serviceName).join('، ')}</dd></div> : null}
            </dl>
          </div>

          <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h2 className="text-sm font-bold text-brand-ink">{t('trkBkTimeline')}</h2>
            <ol className="mt-3 space-y-3">
              {booking.history.map((h, i) => (
                <li key={`${h.status}-${h.createdAt}`} className="flex items-start gap-3">
                  <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${i === booking.history.length - 1 ? 'bg-brand-lime-dark ring-4 ring-brand-lime/40' : 'bg-slate-300'}`} aria-hidden="true" />
                  <span>
                    <span className="block font-semibold text-brand-ink">{label(h.status)}</span>
                    <span className="block text-xs text-muted">{formatDateTime(h.createdAt, locale)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      ) : null}
    </>
  );
}
