'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { formatDateTime, formatNumber, formatPrice } from '@/lib/format';
import { useLocale } from '@/components/LocaleProvider';
import { PageHeader, Panel, StatusBadge, filterControl } from '@/components/admin/kit';
import OrderDetailsDialog from '@/components/admin/OrderDetailsDialog';
import BookingDetailsDialog from '@/components/admin/BookingDetailsDialog';
import CarLoader from '@/components/ui/CarLoader';
import { Button } from '@/components/ui/Button';
import { CartIcon, WrenchIcon } from '@/components/ui/Icons';

type Found = { key: string; name: string; phone: string; lastAt: string; hasAccount: boolean };
type Listing = { items: Found[]; total: number; page: number; pageSize: number };
const PAGE_SIZE = 20;
const EXPORT_PAGE = 50;
const EXPORT_MAX_PAGES = 200; // 10,000 customers

/** One CSV cell. A cell that starts with = + - or @ would be run as a formula by a spreadsheet, so it is marked as text. */
const csvCell = (v: string | number) => {
  const text = String(v);
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};
/** A phone made only of digits is written as ="0101..." so Excel keeps the leading zero (digits only: nothing can run). */
const phoneCell = (p: string) => (/^\d+$/.test(p) ? `="${p}"` : csvCell(p));
type Service = { slug: string; translations?: { locale: string; name: string }[] };
type OrderEvent = { type: 'order'; id: string; at: string; via: 'account' | 'phone'; orderNumber: string; status: string; paymentStatus: string; total: string; itemCount: number };
type BookingEvent = { type: 'booking'; id: string; at: string; via: 'account' | 'phone'; bookingRef: string; status: string; date: string; startTime: string; completedAt: string | null; licenseNumber: string; vehicle: string; services: Service[] };
type Customer = {
  key: string; name: string; phone: string; address: string | null; hasAccount: boolean; viaPhone: number;
  stats: { orders: number | null; paidOrders: number | null; totalSpent: string | null; completedBookings: number | null; bookings: number | null; lastInteraction: string | null };
  timeline: (OrderEvent | BookingEvent)[];
};

const ltr = { textAlign: 'start' } as const;

function CustomersContent() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [found, setFound] = useState<{ id: string; list: Listing | null; failed: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const [key, setKey] = useState(params.get('key') ?? '');
  const [customer, setCustomer] = useState<{ key: string; data: Customer | null; failed: boolean } | null>(null);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [openBooking, setOpenBooking] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const id = setTimeout(() => { setQ(text.trim()); setPage(1); }, 350);
    return () => clearTimeout(id);
  }, [text]);

  const searchable = !q || q.replace(/\D/g, '').length >= 3 || q.length >= 2;
  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportFailed(false);
    try {
      // Every customer matching the search, not only the page on screen.
      const all: (Found & { records: number })[] = [];
      for (let p = 1; p <= EXPORT_MAX_PAGES; p++) {
        const res = await apiGet<Listing & { items: (Found & { records: number })[] }>(`/customers?limit=${EXPORT_PAGE}&page=${p}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
        all.push(...res.items);
        if (all.length >= res.total || res.items.length === 0) break;
      }
      const head = [t('cuColName'), t('admPhone'), t('cuColType'), t('cuColLast'), t('cuColRecords')].map(csvCell).join(',');
      const lines = all.map((c) => [csvCell(c.name || t('admGuest')), phoneCell(c.phone), csvCell(c.hasAccount ? t('cuHasAccount') : t('cuGuest')), csvCell(c.lastAt.slice(0, 10)), csvCell(c.records)].join(','));
      // The BOM makes Excel read the file as UTF-8, so Arabic names are not garbled.
      const blob = new Blob([`﻿${[head, ...lines].join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  };

  const reqId = `${q}|${page}|${retry}`;
  useEffect(() => {
    if (!searchable) return;
    let alive = true;
    apiGet<Listing>(`/customers?limit=${PAGE_SIZE}&page=${page}${q ? `&q=${encodeURIComponent(q)}` : ''}`)
      .then((list) => alive && setFound({ id: reqId, list, failed: false }))
      .catch(() => alive && setFound({ id: reqId, list: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [q, page, retry, searchable, reqId]);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    apiGet<Customer>(`/customers/history?key=${encodeURIComponent(key)}`)
      .then((data) => alive && setCustomer({ key, data, failed: false }))
      .catch(() => alive && setCustomer({ key, data: null, failed: true }));
    return () => {
      alive = false;
    };
  }, [key, reload]);

  const searching = searchable && found?.id !== reqId;
  const results = searchable && found?.id === reqId ? found : null;
  const totalPages = results?.list ? Math.max(1, Math.ceil(results.list.total / results.list.pageSize)) : 1;
  const loadingCustomer = Boolean(key) && customer?.key !== key;
  const data = !loadingCustomer && customer?.key === key ? customer.data : null;
  const customerFailed = Boolean(key) && !loadingCustomer && customer?.failed;

  const money = (v: string | number) => formatPrice(Number(v), locale);
  const serviceName = (s: Service) =>
    s.slug === 'general-maintenance' ? t('bkOther') : s.translations?.find((x) => x.locale === locale)?.name ?? s.translations?.[0]?.name ?? s.slug;
  const tiles = data
    ? ([
        data.stats.orders !== null ? { label: t('cuOrders'), value: formatNumber(data.stats.orders, locale) } : null,
        data.stats.completedBookings !== null ? { label: t('cuDoneBookings'), value: formatNumber(data.stats.completedBookings, locale) } : null,
        data.stats.totalSpent !== null ? { label: t('cuSpent'), value: money(data.stats.totalSpent), note: t('cuSpentNote') } : null,
        data.stats.lastInteraction ? { label: t('cuLast'), value: formatDateTime(data.stats.lastInteraction, locale, false) } : null,
      ].filter(Boolean) as { label: string; value: string; note?: string }[])
    : [];

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t('cuTitle')} subtitle={t('cuSub')} />

      {!key ? (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <input
              suppressHydrationWarning
              type="search"
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label={t('cuSearch')}
              placeholder={t('cuSearch')}
              className={`${filterControl} min-w-0 flex-1`}
            />
            <Button variant="outline" onClick={() => void exportCsv()} disabled={exporting || !searchable}>{exporting ? t('cuExporting') : t('rpExport')}</Button>
          </div>
          {exportFailed ? <p role="alert" className="mt-3 rounded-2xl bg-red-50 p-3 text-sm font-semibold text-red-800">{t('cuExportFail')}</p> : null}
          <div aria-live="polite">
            {!searchable ? <p className="mt-4 text-sm text-muted">{t('cuMin')}</p> : searching ? (
              <div className="grid place-items-center py-10"><CarLoader label={t('loadingLabel')} /></div>
            ) : results?.failed ? (
              <div role="alert" className="mt-4 rounded-2xl bg-red-50 p-4 font-semibold text-red-800">
                {t('admLoadError')} <Button variant="outline" className="ms-2" onClick={() => setRetry((n) => n + 1)}>{t('hsRetry')}</Button>
              </div>
            ) : results?.list && results.list.items.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-card p-8 text-center font-semibold text-brand-ink">{q ? t('cuNoMatch') : t('cuNoCustomers')}</p>
            ) : results?.list ? (
              <>
                <p className="mt-4 text-sm font-bold text-brand-ink">{t('cuCount').replace('{n}', formatNumber(results.list.total, locale))}</p>
                <ul className="mt-2 space-y-2">
                  {results.list.items.map((c) => (
                    <li key={c.key}>
                      <button type="button" onClick={() => setKey(c.key)} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-start transition hover:border-brand-ink/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                        <span className="min-w-0">
                          <span className="block truncate font-extrabold text-brand-ink">{c.name || t('admGuest')}</span>
                          <span className="block text-sm text-muted" dir="ltr" style={ltr}>{c.phone || '—'}</span>
                        </span>
                        <span className="shrink-0 text-end text-xs font-semibold text-muted">
                          <span className={`mb-1 inline-block rounded-full px-2.5 py-1 font-bold ${c.hasAccount ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-brand-ink/70'}`}>{c.hasAccount ? t('cuHasAccount') : t('cuGuest')}</span>
                          <span className="block">{formatDateTime(c.lastAt, locale, false)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {totalPages > 1 ? (
                  <nav className="mt-4 flex items-center justify-between gap-3" aria-label={t('cuTitle')}>
                    <Button variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>{t('apPrev')}</Button>
                    <span className="text-sm font-bold text-brand-ink">{t('cuPageOf').replace('{p}', formatNumber(page, locale)).replace('{n}', formatNumber(totalPages, locale))}</span>
                    <Button variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>{t('apNext')}</Button>
                  </nav>
                ) : null}
              </>
            ) : null}
          </div>
        </>
      ) : (
        <div className="mt-5">
          <Button variant="outline" onClick={() => { setKey(''); setCustomer(null); }}>{t('cuBack')}</Button>
          {loadingCustomer ? <div className="grid place-items-center py-16"><CarLoader label={t('loadingLabel')} /></div> : null}
          {customerFailed ? <p role="alert" className="mt-4 rounded-2xl bg-red-50 p-5 font-semibold text-red-800">{t('cuLoadError')}</p> : null}
          {data ? (
            <>
              <Panel className="mt-4">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-xl font-extrabold text-brand-ink">{data.name || t('admGuest')}</h2>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${data.hasAccount ? 'bg-green-100 text-green-800' : 'bg-slate-200 text-brand-ink/70'}`}>{data.hasAccount ? t('cuHasAccount') : t('cuGuest')}</span>
                </div>
                <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-muted">{t('admPhone')}</dt><dd className="font-bold text-brand-ink" dir="ltr" style={ltr}>{data.phone || '—'}</dd></div>
                  <div><dt className="text-muted">{t('admAddress')}</dt><dd className="font-bold text-brand-ink">{data.address || '—'}</dd></div>
                </dl>
              </Panel>

              <ul className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                {tiles.map((x) => (
                  <li key={x.label} className="rounded-2xl border border-border bg-card p-4">
                    <p className="text-xs font-bold text-muted">{x.label}</p>
                    <p className="mt-1 text-xl font-extrabold text-brand-ink md:text-2xl" dir="ltr" style={ltr}>{x.value}</p>
                    {x.note ? <p className="mt-0.5 text-xs text-muted">{x.note}</p> : null}
                  </li>
                ))}
              </ul>

              <section aria-labelledby="timeline" className="mt-6">
                <h2 id="timeline" className="text-lg font-extrabold text-brand-ink">{t('cuTimeline')}</h2>
                {data.viaPhone > 0 ? <p className="mt-1 text-sm text-muted">{t('cuViaPhoneNote').replace('{n}', String(data.viaPhone))}</p> : null}
                {data.timeline.length === 0 ? <p className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-card p-8 text-center text-muted">{t('cuEmptyTimeline')}</p> : (
                  <ol className="mt-3 space-y-2">
                    {data.timeline.map((e) => (
                      <li key={`${e.type}-${e.id}`}>
                        <button type="button" onClick={() => (e.type === 'order' ? setOpenOrder(e.id) : setOpenBooking(e.id))} className="flex w-full items-start gap-3 rounded-2xl border border-border bg-card p-4 text-start transition hover:border-brand-ink/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                          <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${e.type === 'order' ? 'bg-brand-ink text-brand-lime' : 'bg-brand-lime text-brand-ink'}`} aria-hidden="true">
                            {e.type === 'order' ? <CartIcon width={20} height={20} /> : <WrenchIcon width={20} height={20} />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-extrabold text-brand-ink">{e.type === 'order' ? t('cuOrder') : t('cuBooking')}</span>
                              <span className="text-sm text-muted" dir="ltr">{e.type === 'order' ? e.orderNumber : e.bookingRef}</span>
                              {e.via === 'phone' ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">{t('cuViaPhone')}</span> : null}
                            </span>
                            {e.type === 'order' ? (
                              <span className="mt-1 block text-sm text-brand-ink/80">{t('cuItems').replace('{n}', String(e.itemCount))} · <span className="font-bold">{money(e.total)}</span></span>
                            ) : (
                              <span className="mt-1 block text-sm text-brand-ink/80">{[e.services.map(serviceName).join('، '), e.licenseNumber, e.vehicle].filter(Boolean).join(' · ')}</span>
                            )}
                            <span className="mt-1 block text-xs text-muted">
                              {e.type === 'order' ? formatDateTime(e.at, locale) : <>{formatDateTime(e.date, locale, false)} · <span dir="ltr">{e.startTime}</span>{e.completedAt ? <> · {t('bkwDoneAt').replace('{time}', formatDateTime(e.completedAt, locale))}</> : null}</>}
                            </span>
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-1">
                            <StatusBadge kind={e.type === 'order' ? 'order' : 'booking'} status={e.status} />
                            {e.type === 'order' ? <StatusBadge kind="payment" status={e.paymentStatus} /> : null}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          ) : null}
        </div>
      )}

      {openOrder ? <OrderDetailsDialog orderId={openOrder} onClose={() => setOpenOrder(null)} /> : null}
      {openBooking ? <BookingDetailsDialog bookingId={openBooking} onClose={() => setOpenBooking(null)} onChanged={() => setReload((n) => n + 1)} /> : null}
    </div>
  );
}

export default function AdminCustomersPage() {
  return (
    <Suspense fallback={null}>
      <CustomersContent />
    </Suspense>
  );
}
