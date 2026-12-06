'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { formatDateTime, formatPrice } from '@/lib/format';
import { partName } from '@/lib/part-name';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import { SearchIcon } from '@/components/ui/Icons';
import { StatusBadge } from '@/components/admin/kit';
import OrderDetailsDialog from '@/components/admin/OrderDetailsDialog';
import BookingDetailsDialog from '@/components/admin/BookingDetailsDialog';

type Results = {
  orders: { id: string; orderNumber: string; status: string; total: string; createdAt: string; name: string }[] | null;
  bookings: { id: string; bookingRef: string; status: string; date: string; startTime: string; fullName: string; licenseNumber: string }[] | null;
  customers: { key: string; name: string; phone: string; lastAt: string; hasAccount: boolean }[] | null;
  parts: { id: string; sku: string; partCode: string | null; brand: string | null; isActive: boolean; translations: { locale: string; name: string }[] }[] | null;
};

const DELAY_MS = 300;
const usable = (q: string) => q.length >= 2 || q.replace(/\D/g, '').length >= 3;
const row = 'flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-start transition hover:border-brand-ink/40 focus-visible:outline-2 focus-visible:outline-brand-ink';

/** The staff search box: one text for orders, bookings, customers and parts. Each section shows only what the role may see. */
export default function AdminSearch() {
  const { t, locale } = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [state, setState] = useState<{ q: string; results: Results | null; failed: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [openBooking, setOpenBooking] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  // "/" opens the box, unless the person is typing somewhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const q = text.trim();
  useEffect(() => {
    if (!open || !usable(q)) return;
    let alive = true;
    const timer = setTimeout(() => {
      apiGet<Results>(`/dashboard/search?q=${encodeURIComponent(q)}`)
        .then((results) => alive && setState({ q, results, failed: false }))
        .catch(() => alive && setState({ q, results: null, failed: true }));
    }, DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, q, retry]);

  const close = () => {
    setOpen(false);
    setText('');
    setState(null);
  };
  const go = (href: string) => {
    close();
    router.push(href);
  };

  const current = state && state.q === q && usable(q) ? state : null;
  const results = current?.results ?? null;
  const total = results ? [results.orders, results.bookings, results.customers, results.parts].reduce((n, s) => n + (s?.length ?? 0), 0) : 0;
  const waiting = usable(q) && !current;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-keyshortcuts="/"
        aria-label={t('asTitle')}
        title={t('asTitle')}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-brand-bone/90 transition hover:bg-white/10 hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-brand-lime sm:flex sm:w-full sm:max-w-md sm:items-center sm:justify-start sm:gap-2 sm:border sm:border-white/15 sm:bg-white/10 sm:px-3 sm:text-sm sm:font-medium sm:text-brand-bone/70 sm:hover:text-brand-bone"
      >
        <SearchIcon width={18} height={18} className="shrink-0" />
        <span className="hidden min-w-0 flex-1 truncate text-start sm:block">{t('asPlaceholderShort')}</span>
        <kbd className="hidden rounded border border-white/25 px-1.5 text-xs font-normal sm:inline" aria-hidden="true">/</kbd>
      </button>

      {open ? (
        <Modal title={t('asTitle')} onClose={close} size="lg">
          <div className="space-y-4 p-6">
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={100}
              autoFocus
              placeholder={t('asPlaceholder')}
              aria-label={t('asTitle')}
              className="h-12 w-full rounded-xl border border-border bg-card px-4 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40"
            />
            <div aria-live="polite">
              {!usable(q) ? <p className="text-sm text-muted">{t('asHint')}</p> : null}
              {waiting ? <p className="text-sm text-muted">{t('asSearching')}</p> : null}
              {current?.failed ? (
                <p role="alert" className="text-sm font-semibold text-red-800">
                  {t('asFail')}{' '}
                  <button type="button" className="underline" onClick={() => { setState(null); setRetry((n) => n + 1); }}>{t('hsRetry')}</button>
                </p>
              ) : null}
              {results && total === 0 ? <p className="text-sm text-muted">{t('asNone')}</p> : null}
            </div>

            {results?.orders?.length ? (
              <section aria-label={t('asOrders')} className="space-y-2">
                <h3 className="text-sm font-extrabold text-brand-ink">{t('asOrders')}</h3>
                {results.orders.map((o) => (
                  <button key={o.id} type="button" className={row} onClick={() => { close(); setOpenOrder(o.id); }}>
                    <span className="min-w-0">
                      <span className="block font-bold text-brand-ink" dir="ltr">{o.orderNumber}</span>
                      <span className="block truncate text-sm text-muted">{[o.name, formatPrice(Number(o.total), locale), formatDateTime(o.createdAt, locale, false)].filter(Boolean).join(' · ')}</span>
                    </span>
                    <StatusBadge kind="order" status={o.status} />
                  </button>
                ))}
              </section>
            ) : null}

            {results?.bookings?.length ? (
              <section aria-label={t('asBookings')} className="space-y-2">
                <h3 className="text-sm font-extrabold text-brand-ink">{t('asBookings')}</h3>
                {results.bookings.map((b) => (
                  <button key={b.id} type="button" className={row} onClick={() => { close(); setOpenBooking(b.id); }}>
                    <span className="min-w-0">
                      <span className="block font-bold text-brand-ink" dir="ltr">{b.bookingRef}</span>
                      <span className="block truncate text-sm text-muted">{[b.fullName, b.licenseNumber, formatDateTime(b.date, locale, false), b.startTime].filter(Boolean).join(' · ')}</span>
                    </span>
                    <StatusBadge kind="booking" status={b.status} />
                  </button>
                ))}
              </section>
            ) : null}

            {results?.customers?.length ? (
              <section aria-label={t('asCustomers')} className="space-y-2">
                <h3 className="text-sm font-extrabold text-brand-ink">{t('asCustomers')}</h3>
                {results.customers.map((c) => (
                  <button key={c.key} type="button" className={row} onClick={() => go(`/admin/customers?key=${encodeURIComponent(c.key)}`)}>
                    <span className="min-w-0 truncate font-bold text-brand-ink">{c.name || c.phone}</span>
                    <span className="shrink-0 text-sm text-muted" dir="ltr">{c.phone}</span>
                  </button>
                ))}
              </section>
            ) : null}

            {results?.parts?.length ? (
              <section aria-label={t('asParts')} className="space-y-2">
                <h3 className="text-sm font-extrabold text-brand-ink">{t('asParts')}</h3>
                {results.parts.map((p) => (
                  <button key={p.id} type="button" className={row} onClick={() => go(`/admin/products?q=${encodeURIComponent(p.sku)}`)}>
                    <span className="min-w-0 truncate font-bold text-brand-ink">{partName(p.translations, p.sku)}</span>
                    <span className="shrink-0 text-sm text-muted" dir="ltr">{p.partCode || p.sku}</span>
                  </button>
                ))}
              </section>
            ) : null}
          </div>
        </Modal>
      ) : null}

      {openOrder ? <OrderDetailsDialog orderId={openOrder} onClose={() => setOpenOrder(null)} /> : null}
      {openBooking ? <BookingDetailsDialog bookingId={openBooking} onClose={() => setOpenBooking(null)} /> : null}
    </>
  );
}
