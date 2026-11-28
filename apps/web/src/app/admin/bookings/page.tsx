'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiPatch } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import { Column, DataTable, FilterBar, ListState, PageHeader, Pager, StatusSelect, filterControl } from '@/components/admin/kit';
import { CloseIcon } from '@/components/ui/Icons';
import { Button } from '@/components/ui/Button';
import BusinessHoursDialog from '@/components/admin/BusinessHoursDialog';

type Booking = {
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
  createdAt: string;
  model?: { name: string } | null;
  services: { serviceType: { slug: string; translations?: { locale: string; name: string }[] } }[];
};

/** Choices shown for each status (the API accepts any; this keeps mis-clicks from skipping steps). */
const NEXT: Record<string, string[]> = {
  PENDING_CONFIRMATION: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'RESCHEDULED', 'CANCELLED'],
  RESCHEDULED: ['CONFIRMED', 'CANCELLED'],
};

function BookingsContent() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [date, setDate] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [hoursOpen, setHoursOpen] = useState(false);
  const list = useAdminList<Booking>('/bookings', { page, limit: 20, status, date });

  const move = async (b: Booking, next: string) => {
    if (busy) return;
    const previous = b.status;
    setBusy(b.id);
    list.update(b.id, { status: next });
    try {
      await apiPatch(`/bookings/${b.id}/status`, { status: next });
      showToast({ message: t('admStatusChanged') });
    } catch {
      list.update(b.id, { status: previous });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  // "Other" is stored as the general-maintenance service; the customer's own words are in the notes.
  const serviceName = (s: Booking['services'][number]) =>
    s.serviceType.slug === 'general-maintenance' ? t('bkOther') : s.serviceType.translations?.find((x) => x.locale === locale)?.name ?? s.serviceType.translations?.[0]?.name ?? s.serviceType.slug;

  const columns: Column<Booking>[] = [
    {
      key: 'ref', header: t('admRef'), primary: true,
      cell: (b) => (<span className="block"><span className="block font-mono text-sm font-extrabold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{b.bookingRef}</span><span className="block text-xs text-muted">{formatDateTime(b.createdAt, locale)}</span></span>),
    },
    { key: 'customer', header: t('admCustomer'), cell: (b) => (<span className="block"><span className="block font-semibold text-brand-ink">{b.fullName}</span><span className="block text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{b.phone}</span></span>) },
    { key: 'vehicle', header: t('admVehicle'), cell: (b) => (<span className="block"><span className="block font-semibold text-brand-ink">{b.licenseNumber}</span><span className="block text-xs text-muted">{[b.model?.name, b.vehicleYear].filter(Boolean).join(' · ')}</span></span>) },
    {
      key: 'services', header: t('admServices'),
      cell: (b) => (
        <span className="block max-w-xs">
          <span className="block font-semibold text-brand-ink">{b.services.map(serviceName).join('، ')}</span>
          {b.notes ? <span className="mt-0.5 line-clamp-2 block text-xs text-muted" title={b.notes}>{b.notes}</span> : null}
        </span>
      ),
    },
    { key: 'when', header: t('admWhen'), cell: (b) => (<span className="block whitespace-nowrap"><span className="block font-semibold text-brand-ink">{formatDateTime(b.date, locale, false)}</span><span className="block text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{b.startTime}</span></span>) },
    { key: 'status', header: t('admFilterStatus'), actions: true, cell: (b) => <StatusSelect kind="booking" value={b.status} options={NEXT[b.status] ?? []} disabled={busy === b.id} label={`${t('admFilterStatus')}: ${b.bookingRef}`} onChange={(next) => void move(b, next)} /> },
  ];

  const filtered = Boolean(status || date);

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t('admBookingsTitle')} subtitle={t('admBookingsSub')} actions={<Button variant="secondary" onClick={() => setHoursOpen(true)}>{t('admHoursBtn')}</Button>} />
      <FilterBar>
        <select suppressHydrationWarning aria-label={t('admFilterStatus')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={filterControl}>
          <option value="">{t('admFilterAllStatuses')}</option>
          {Object.keys(STATUS.booking).map((s) => <option key={s} value={s}>{t(STATUS.booking[s].label)}</option>)}
        </select>
        <label className="inline-flex items-center gap-2 text-sm font-bold text-brand-ink">
          {t('admFilterDate')}
          <input suppressHydrationWarning type="date" value={date} onChange={(e) => { setDate(e.target.value); setPage(1); }} className={filterControl} />
        </label>
        {filtered ? (
          <button type="button" onClick={() => { setStatus(''); setDate(''); setPage(1); }} className="inline-flex items-center gap-1 text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">
            <CloseIcon width={14} height={14} />{t('admClearFilters')}
          </button>
        ) : null}
      </FilterBar>
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(list.total))}</p> : null}
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <DataTable rows={list.items} columns={columns} />
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>
      {hoursOpen ? <BusinessHoursDialog onClose={() => setHoursOpen(false)} /> : null}
    </div>
  );
}

export default function AdminBookingsPage() {
  return (
    <Suspense fallback={null}>
      <BookingsContent />
    </Suspense>
  );
}
