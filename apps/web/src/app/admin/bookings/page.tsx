'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { showToast } from '@/lib/toast';
import { useFocusedList } from '@/lib/use-admin-list';
import { useBookingActions, type ActionResult, type BookingAction } from '@/lib/booking-actions';
import { useLocale } from '@/components/LocaleProvider';
import { FilterBar, ListState, PageHeader, Pager, StatusBadge, filterControl } from '@/components/admin/kit';
import FocusBanner, { FOCUS_CARD, useFocus } from '@/components/admin/FocusBanner';
import BookingDetailsDialog, { isActiveBooking, type BookingDetails } from '@/components/admin/BookingDetailsDialog';
import BusinessHoursDialog from '@/components/admin/BusinessHoursDialog';
import BlockedHoursDialog from '@/components/admin/BlockedHoursDialog';
import BookingRemindersDialog from '@/components/admin/BookingRemindersDialog';
import DueMaintenanceDialog from '@/components/admin/DueMaintenanceDialog';
import ConfirmWhatsAppButton from '@/components/admin/ConfirmWhatsAppButton';
import WhatsAppConfirmedBadge from '@/components/admin/WhatsAppConfirmedBadge';
import ConfirmationTemplateDialog from '@/components/admin/ConfirmationTemplateDialog';
import { Button } from '@/components/ui/Button';
import ExportButton from '@/components/admin/ExportButton';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import ManualBookingDialog from '@/components/admin/ManualBookingDialog';
import DoneWhatsAppButton from '@/components/admin/DoneWhatsAppButton';
import Modal from '@/components/ui/Modal';
import type { TranslationKey } from '@/lib/i18n';

type Scope = 'today' | 'upcoming' | 'all' | 'completed';
type Summary = { date: string; total: number; awaiting: number; confirmed: number; completed: number; cancelled: number };
type Booking = Omit<BookingDetails, 'statusHistory' | 'order'>;

const SCOPES: { id: Scope; label: TranslationKey; title: TranslationKey }[] = [
  { id: 'today', label: 'bkwScopeToday', title: 'bkwToday' },
  { id: 'upcoming', label: 'bkwScopeUpcoming', title: 'bkwTitleUpcoming' },
  { id: 'all', label: 'bkwScopeAll', title: 'bkwTitleAll' },
  { id: 'completed', label: 'bkwScopeDone', title: 'bkwTitleDone' },
];

function BookingsContent() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const initial = params.get('scope');
  // Opened from a notification: all bookings, with that one marked.
  const focus = useFocus();
  const [pickedScope, setScope] = useState<Scope | null>(null);
  const scope: Scope = pickedScope ?? (focus ? 'all' : SCOPES.some((x) => x.id === initial) ? (initial as Scope) : 'today');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [hoursOpen, setHoursOpen] = useState(false);
  const [blocksOpen, setBlocksOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [dueOpen, setDueOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState<'booking' | 'done' | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // The visit just recorded as done, offered its WhatsApp message (its card may already have left the list).
  const [doneFor, setDoneFor] = useState<Booking | null>(null);
  // Tomorrow's bookings not yet reminded (null until known); the dialog refreshes it.
  const [remindersLeft, setRemindersLeft] = useState<number | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ booking: Booking; action: 'complete' | 'cancel' } | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [summaryKey, setSummaryKey] = useState(0);
  const actions = useBookingActions();
  const list = useFocusedList<Booking>('/bookings', { scope, status: scope === 'all' ? status : '', search, page, limit: 20 },
    focus ? { params: { scope: 'all', search: focus }, match: (b) => b.bookingRef === focus } : null, page === 1 && scope === 'all' && !status && !search);

  useEffect(() => {
    let alive = true;
    apiGet<{ items: { remindedAt: string | null }[] }>('/bookings/reminders')
      .then((d) => alive && setRemindersLeft(d.items.filter((i) => !i.remindedAt).length))
      .catch(() => undefined); // only a number on a button; the dialog reports its own failure
    return () => {
      alive = false;
    };
  }, []);

  // Search waits for a pause in typing so it does not call the API on every key.
  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(text.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(id);
  }, [text]);

  useEffect(() => {
    let alive = true;
    apiGet<Summary>('/bookings/summary')
      .then((s) => alive && setSummary(s))
      .catch(() => alive && setSummary(null));
    return () => {
      alive = false;
    };
  }, [summaryKey]);

  const apply = (id: string, r: ActionResult) => {
    // Active views only hold bookings that still need work: a finished or cancelled one leaves the list.
    if ((scope === 'today' || scope === 'upcoming') && !isActiveBooking(r.status)) setGone((g) => new Set(g).add(id));
    else list.update(id, { status: r.status, completedAt: r.completedAt ?? null, completedBy: r.completedBy ?? null });
    setSummaryKey((n) => n + 1);
  };

  const act = async (b: Booking, action: BookingAction) => {
    const r = await actions.run(b.id, action);
    if (!r) return;
    if (typeof r === 'string') {
      if (r === 'conflict') {
        list.reload();
        setSummaryKey((n) => n + 1);
      }
      return;
    }
    apply(b.id, r);
    if (action === 'complete') setDoneFor(b);
    showToast({ message: t(action === 'complete' ? 'bkwDoneToast' : action === 'confirm' ? 'bkwConfirmedToast' : 'bkwCancelledToast') });
  };

  const serviceName = (s: Booking['services'][number]) =>
    s.serviceType.slug === 'general-maintenance' ? t('bkOther') : s.serviceType.translations?.find((x) => x.locale === locale)?.name ?? s.serviceType.translations?.[0]?.name ?? s.serviceType.slug;

  const rows = list.items.filter((b) => !gone.has(b.id));
  const hidden = list.items.length - rows.length;
  const current = SCOPES.find((s) => s.id === scope)!;
  const todayLabel = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' }).format(new Date());

  const stats: { key: TranslationKey; value: number | undefined; tone: string }[] = [
    { key: 'bkwSumTotal', value: summary?.total, tone: 'text-brand-ink' },
    { key: 'bkwSumAwaiting', value: summary?.awaiting, tone: 'text-amber-700' },
    { key: 'bkwSumConfirmed', value: summary?.confirmed, tone: 'text-brand-ink' },
    { key: 'bkwSumDone', value: summary?.completed, tone: 'text-green-700' },
    { key: 'bkwSumCancelled', value: summary?.cancelled, tone: 'text-red-700' },
  ];

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader
        title={t(current.title)}
        subtitle={scope === 'today' ? todayLabel : t('admBookingsSub')}
        actions={
          <div className="flex flex-wrap gap-2">
            <ExportButton<Booking>
              path="/bookings"
              params={{ scope, status: scope === 'all' ? status : '', search }}
              filename={`bookings-${scope}`}
              columns={[
                { header: t('exRef'), value: (b) => b.bookingRef },
                { header: t('exDate'), value: (b) => String(b.date).slice(0, 10) },
                { header: t('exTime'), value: (b) => b.startTime },
                { header: t('admCustomer'), value: (b) => b.fullName },
                { header: t('admPhone'), value: (b) => b.phone, phone: true },
                { header: t('exLicense'), value: (b) => b.licenseNumber },
                { header: t('exVehicle'), value: (b) => [b.model?.name, b.vehicleYear].filter(Boolean).join(' ') },
                { header: t('exServices'), value: (b) => b.services.map((s) => s.serviceType.translations?.find((x) => x.locale === locale)?.name ?? s.serviceType.slug).join(' | ') },
                { header: t('admFilterStatus'), value: (b) => b.status },
              ]}
            />
            <Button onClick={() => setAddOpen(true)}>{t('mtAddBtn')}</Button>
            <Button variant="secondary" onClick={() => setRemindersOpen(true)}>
              {t('bkrBtn')}
              {remindersLeft ? <span className="ms-2 rounded-full bg-brand-lime px-2 py-0.5 text-xs font-extrabold text-brand-ink">{remindersLeft}</span> : null}
            </Button>
            <Button variant="secondary" onClick={() => setDueOpen(true)}>{t('mdTitle')}</Button>
            <Button variant="secondary" onClick={() => setTemplateOpen('booking')}>{t('bkcEditBtn')}</Button>
            <Button variant="secondary" onClick={() => setTemplateOpen('done')}>{t('mtDoneEdit')}</Button>
            <Button variant="secondary" onClick={() => setBlocksOpen(true)}>{t('admBlockBtnOpen')}</Button>
            <Button variant="secondary" onClick={() => setHoursOpen(true)}>{t('admHoursBtn')}</Button>
          </div>
        }
      />

      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5" aria-live="polite">
        {stats.map((s) => (
          <div key={s.key} className="rounded-2xl border border-border bg-card px-4 py-3">
            <dt className="text-xs font-bold text-muted">{t(s.key)}</dt>
            <dd className={`mt-1 text-2xl font-extrabold ${s.tone}`}>{s.value ?? '—'}</dd>
          </div>
        ))}
      </dl>

      {focus ? <FocusBanner ready={!list.loading} missing={list.missing} /> : null}

      <div role="tablist" aria-label={t('admBookingsTitle')} className="mt-5 flex flex-wrap gap-2">
        {SCOPES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={scope === s.id}
            onClick={() => { setScope(s.id); setStatus(''); setPage(1); }}
            className={`h-11 rounded-full px-5 text-sm font-extrabold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${scope === s.id ? 'bg-brand-ink text-white' : 'border border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`}
          >
            {t(s.label)}
          </button>
        ))}
      </div>

      <FilterBar>
        <input
          suppressHydrationWarning
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={t('bkwSearch')}
          placeholder={t('bkwSearch')}
          className={`${filterControl} min-w-0 flex-1 basis-60`}
        />
        {scope === 'all' ? (
          <select suppressHydrationWarning aria-label={t('admFilterStatus')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={filterControl}>
            <option value="">{t('admFilterAllStatuses')}</option>
            {Object.keys(STATUS.booking).map((s) => <option key={s} value={s}>{t(STATUS.booking[s].label)}</option>)}
          </select>
        ) : null}
      </FilterBar>

      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(Math.max(0, list.total - hidden)))}</p> : null}

      <ListState loading={list.loading} failed={list.failed} empty={rows.length === 0} onRetry={list.reload}>
        <ul className="mt-3 space-y-3">
          {rows.map((b) => {
            const failure = actions.failures[b.id];
            const working = actions.busy === b.id;
            const active = isActiveBooking(b.status);
            return (
              <li key={b.id} className={`rounded-2xl border border-border bg-card p-4 ${b.bookingRef === focus ? FOCUS_CARD : ''}`}>
                <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                  <div className="min-w-[4.5rem] text-center">
                    <p className="text-2xl font-extrabold leading-none text-brand-ink" dir="ltr">{b.startTime}</p>
                    {scope !== 'today' ? <p className="mt-1 text-xs font-semibold text-muted">{formatDateTime(b.date, locale, false)}</p> : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold text-brand-ink">{b.fullName}</p>
                    <p className="text-sm text-muted" dir="ltr" style={{ textAlign: 'start' }}>{b.phone}</p>
                    <p className="mt-1 text-sm font-semibold text-brand-ink">
                      {[b.licenseNumber, b.model?.name, b.vehicleYear].filter(Boolean).join(' · ')}
                    </p>
                    <p className="text-sm text-brand-ink/80">{b.services.map(serviceName).join('، ')}</p>
                    {b.notes ? <p className="mt-0.5 line-clamp-2 text-xs text-muted" title={b.notes}>{b.notes}</p> : null}
                    {b.status === 'COMPLETED' && b.completedAt ? (
                      <p className="mt-1 text-xs font-semibold text-green-800">
                        {b.completedBy ? `${t('bkwDoneBy').replace('{name}', b.completedBy)} ` : ''}
                        {t('bkwDoneAt').replace('{time}', formatDateTime(b.completedAt, locale))}
                      </p>
                    ) : null}
                  </div>
                  <span className="flex flex-col items-end gap-1.5">
                    <StatusBadge kind="booking" status={b.status} />
                    <WhatsAppConfirmedBadge at={b.whatsappConfirmedAt} by={b.whatsappConfirmedBy} />
                  </span>
                </div>

                {failure ? (
                  <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{t(failure === 'conflict' ? 'bkwConflict' : 'bkwFailed')}</p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
                  <Button variant="outline" onClick={() => setOpenId(b.id)}>{t('bkwDetails')}</Button>
                  {active ? <ConfirmWhatsAppButton bookingId={b.id} onMarked={list.reload} booking={b} phone={b.phone} services={b.services.map(serviceName)} /> : null}
                  {active && b.status === 'PENDING_CONFIRMATION' ? <Button variant="outline" disabled={working} onClick={() => void act(b, 'confirm')}>{t('bkwConfirmBtn')}</Button> : null}
                  {active ? <Button variant="danger" disabled={working} onClick={() => setPending({ booking: b, action: 'cancel' })}>{t('bkwCancelBtn')}</Button> : null}
                  {active ? <Button disabled={working} onClick={() => setPending({ booking: b, action: 'complete' })}>{failure === 'failed' ? t('bkwRetry') : t('bkwComplete')}</Button> : null}
                  {b.status === 'COMPLETED' ? <DoneWhatsAppButton booking={b} services={b.services.map(serviceName)} /> : null}
                </div>
              </li>
            );
          })}
        </ul>
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>

      {templateOpen ? <ConfirmationTemplateDialog kind={templateOpen} onClose={() => setTemplateOpen(null)} /> : null}
      {addOpen ? (
        <ManualBookingDialog
          onClose={() => setAddOpen(false)}
          onSaved={(saved) => {
            setAddOpen(false);
            list.reload();
            setSummaryKey((n) => n + 1);
            if (saved.status === 'COMPLETED') setDoneFor(saved);
          }}
        />
      ) : null}
      {doneFor ? (
        <Modal title={t('bkwComplete')} onClose={() => setDoneFor(null)}>
          <div className="space-y-4 px-6 py-5">
            <p className="font-semibold text-brand-ink">{doneFor.fullName}</p>
            <p className="text-sm text-muted">{t('mtDoneAsk')}</p>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
              <Button variant="outline" onClick={() => setDoneFor(null)}>{t('mtLater')}</Button>
              <DoneWhatsAppButton booking={doneFor} services={doneFor.services.map(serviceName)} />
            </div>
          </div>
        </Modal>
      ) : null}
      {openId ? (
        <BookingDetailsDialog
          bookingId={openId}
          onClose={() => setOpenId(null)}
          onChanged={(r) => apply(openId, r)}
          onWhatsApp={list.reload}
        />
      ) : null}
      {pending ? (
        <ConfirmDialog
          title={`${t(pending.action === 'complete' ? 'bkwComplete' : 'bkwCancelBtn')} · ${pending.booking.bookingRef}`}
          message={t(pending.action === 'complete' ? 'bkwCompleteMsg' : 'bkwCancelMsg')}
          confirmLabel={t(pending.action === 'complete' ? 'bkwComplete' : 'bkwCancelBtn')}
          tone={pending.action === 'complete' ? 'primary' : 'danger'}
          busy={actions.busy === pending.booking.id}
          onConfirm={() => void act(pending.booking, pending.action).then(() => setPending(null))}
          onClose={() => setPending(null)}
        />
      ) : null}
      {hoursOpen ? <BusinessHoursDialog onClose={() => setHoursOpen(false)} /> : null}
      {dueOpen ? <DueMaintenanceDialog onClose={() => setDueOpen(false)} /> : null}
      {remindersOpen ? <BookingRemindersDialog onClose={() => setRemindersOpen(false)} onCount={setRemindersLeft} /> : null}
      {blocksOpen ? <BlockedHoursDialog onClose={() => setBlocksOpen(false)} /> : null}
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
