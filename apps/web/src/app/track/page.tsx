'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { formatDateTime, formatPrice } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { partName } from '@/lib/part-name';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import PriceText from '@/components/PriceText';
import { CheckIcon } from '@/components/ui/Icons';
import BookingTrack from './BookingTrack';
import ForgotNumber from './ForgotNumber';

type Tracked = {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: 'CASH' | 'CARD';
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  total: string | number;
  createdAt: string;
  items: { sku: string; quantity: number; translations?: { locale: string; name: string }[] }[];
  history: { status: string; createdAt: string }[];
};

const field =
  'mt-1.5 h-12 w-full rounded-xl border border-border bg-card px-4 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** What this browser remembers from the last order, so the form is usually already filled in. */
function remembered(): { orderNumber: string; phone: string } {
  try {
    const last = JSON.parse(sessionStorage.getItem('lastOrder') || 'null') as { orderNumber?: string } | null;
    const contact = JSON.parse(localStorage.getItem('checkoutContact') || 'null') as { guestPhone?: string } | null;
    return { orderNumber: last?.orderNumber ?? '', phone: contact?.guestPhone ?? '' };
  } catch {
    return { orderNumber: '', phone: '' };
  }
}

function TrackForm() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const fromLink = params.get('n') ?? '';
  const bookingFromLink = params.get('b') ?? '';
  // A link with ?b= opens the booking tab; anything else opens the order tab.
  const [tab, setTab] = useState<'order' | 'booking'>(bookingFromLink && !fromLink ? 'booking' : 'order');
  const [orderNumber, setOrderNumber] = useState(fromLink);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [order, setOrder] = useState<Tracked | null>(null);

  // Filled in after mount (storage is not available while rendering on the server).
  useEffect(() => {
    const saved = remembered();
    Promise.resolve().then(() => {
      setOrderNumber((current) => current || saved.orderNumber);
      setPhone((current) => current || saved.phone);
    });
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!orderNumber.trim() || !phone.trim()) {
      setProblem(t('trkRequired'));
      return;
    }
    setBusy(true);
    setProblem('');
    try {
      setOrder(await api<Tracked>('/orders/track', { method: 'POST', body: JSON.stringify({ orderNumber: orderNumber.trim(), phone: phone.trim() }) }));
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setProblem(/"statusCode":429/.test(message) ? t('trkTooMany') : t('trkNotFound'));
      setOrder(null);
    } finally {
      setBusy(false);
    }
  };

  const label = (status: string) => (STATUS.order[status] ? t(STATUS.order[status].label) : status);
  const name = (i: Tracked['items'][number]) => partName(i.translations, i.sku);

  return (
    <div className="container-xl py-10 md:py-14">
      <div className="mx-auto max-w-xl">
        <h1 className="font-display text-3xl font-extrabold text-brand-ink md:text-4xl">{t('trkTitle')}</h1>

        <div role="tablist" aria-label={t('trkTitle')} className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-brand-ink/5 p-1">
          {(['order', 'booking'] as const).map((k) => (
            <button key={k} type="button" role="tab" id={`trk-tab-${k}`} aria-selected={tab === k} aria-controls={`trk-panel-${k}`} onClick={() => setTab(k)} className={`h-11 rounded-lg text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${tab === k ? 'bg-card text-brand-ink shadow-sm' : 'text-muted hover:text-brand-ink'}`}>
              {k === 'order' ? t('trkTabOrder') : t('trkTabBooking')}
            </button>
          ))}
        </div>

        <div role="tabpanel" id="trk-panel-booking" aria-labelledby="trk-tab-booking" hidden={tab !== 'booking'}>
          {tab === 'booking' ? <BookingTrack initialRef={bookingFromLink} /> : null}
        </div>

        <div role="tabpanel" id="trk-panel-order" aria-labelledby="trk-tab-order" hidden={tab !== 'order'}>
        <p className="mt-2 text-muted">{t('trkSub')}</p>

        <form onSubmit={submit} noValidate className="mt-6 space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div>
            <label htmlFor="trk-number" className="text-sm font-bold text-brand-ink">{t('orderNumber')}</label>
            <input id="trk-number" dir="ltr" autoComplete="off" autoCapitalize="characters" maxLength={40} placeholder="ORD-…" className={`${field} text-start font-mono`} value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} suppressHydrationWarning />
          </div>
          <div>
            <label htmlFor="trk-phone" className="text-sm font-bold text-brand-ink">{t('trkPhone')}</label>
            <input id="trk-phone" type="tel" dir="ltr" autoComplete="tel" maxLength={20} className={`${field} text-start`} value={phone} onChange={(e) => setPhone(e.target.value)} suppressHydrationWarning />
          </div>
          {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}
          <button type="submit" disabled={busy} aria-busy={busy} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-70">
            {busy ? (<><CarLoader size="xs" className="[&>svg]:w-9" />{t('trkSearching')}</>) : t('trkSubmit')}
          </button>
        </form>
        <ForgotNumber kind="order" />

        {order ? (
          <section aria-live="polite" className="mt-6 space-y-4">
            <div className="rounded-2xl bg-brand-ink p-5 text-brand-bone">
              <p className="text-sm text-brand-bone/70">{t('orderNumber')}</p>
              <p className="font-mono text-xl font-extrabold" dir="ltr" style={{ textAlign: 'start' }}>{order.orderNumber}</p>
              <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-brand-lime px-4 py-1.5 text-sm font-extrabold text-brand-ink">
                <CheckIcon width={14} height={14} strokeWidth={3} />{label(order.status)}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="text-sm font-bold text-brand-ink">{t('trkTimeline')}</h2>
              <ol className="mt-3 space-y-3">
                {order.history.map((h, i) => (
                  <li key={`${h.status}-${h.createdAt}`} className="flex items-start gap-3">
                    <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${i === order.history.length - 1 ? 'bg-brand-lime-dark ring-4 ring-brand-lime/40' : 'bg-slate-300'}`} aria-hidden="true" />
                    <span>
                      <span className="block font-semibold text-brand-ink">{label(h.status)}</span>
                      <span className="block text-xs text-muted">{formatDateTime(h.createdAt, locale)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h2 className="text-sm font-bold text-brand-ink">{t('okItems')}</h2>
              <ul className="mt-2 divide-y divide-border">
                {order.items.map((i) => (
                  <li key={i.sku} className="flex items-center justify-between gap-4 py-2 text-sm">
                    <span className="min-w-0 truncate font-semibold text-brand-ink">{name(i)}</span>
                    <span className="shrink-0 font-bold text-muted" dir="ltr">× {i.quantity}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-3 space-y-1.5 border-t border-border pt-3 text-sm">
                <div className="flex justify-between gap-4"><dt className="text-muted">{t('total')}</dt><dd className="text-lg font-extrabold text-brand-ink" dir="ltr"><PriceText value={formatPrice(order.total, locale)} /></dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">{t('okPayment')}</dt><dd className="font-semibold text-brand-ink">{`${order.paymentMethod === 'CASH' ? t('cash') : t('card')} · ${order.paymentStatus === 'PAID' ? t('okPaid') : t('okPending')}`}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">{t('okFulfillment')}</dt><dd className="font-semibold text-brand-ink">{order.fulfillmentMethod === 'PICKUP' ? t('branchPickup') : t('homeDelivery')}</dd></div>
              </dl>
            </div>
          </section>
        ) : null}
        </div>
      </div>
    </div>
  );
}

export default function TrackPage() {
  return (
    <Suspense fallback={null}>
      <TrackForm />
    </Suspense>
  );
}
