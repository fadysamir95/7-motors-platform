'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiDelete, apiPatch } from '@/lib/api';
import { formatDateTime, formatNumber, formatPrice } from '@/lib/format';
import { conditionLabels } from '@/lib/car-condition';
import { STATUS } from '@/lib/admin-status';
import { showToast } from '@/lib/toast';
import { useFocusedList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import PriceText from '@/components/PriceText';
import type { TranslationKey } from '@/lib/i18n';
import FocusBanner, { FOCUS_CARD, useFocus } from '@/components/admin/FocusBanner';
import ListingReviewDialog from '@/components/admin/ListingReviewDialog';
import ListingDurationDialog from '@/components/admin/ListingDurationDialog';
import ListingMoreMenu from '@/components/admin/ListingMoreMenu';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';
import { Button } from '@/components/ui/Button';
import { FilterBar, ListState, PageHeader, Pager, StatusBadge, filterControl } from '@/components/admin/kit';
import { CarIcon, CloseIcon } from '@/components/ui/Icons';
import ExportButton from '@/components/admin/ExportButton';
import SellerMessageButton from '@/components/admin/SellerMessageButton';
import ConfirmationTemplateDialog from '@/components/admin/ConfirmationTemplateDialog';

type Listing = {
  id: string;
  status: string;
  year: number;
  price: string | number;
  mileage: number;
  transmission: string;
  fuelType: string;
  condition: string;
  description?: string | null;
  inspectionReportUrl?: string | null;
  inspectionReportName?: string | null;
  color?: string | null;
  sellerPhone?: string | null;
  sellerName?: string | null;
  inspectionGovernorate?: string | null;
  trafficUnit?: string | null;
  trimLevel?: string | null;
  inspectionAddress?: string | null;
  expiresAt?: string | null;
  interestCount?: number;
  statusHistory?: { note?: string | null }[];
  rejectionReason?: string | null;
  createdAt: string;
  model?: { name: string } | null;
  seller?: { fullName?: string | null; phone?: string | null } | null;
  images: { id: string; url: string }[];
};

/** The words the listing form stores, shown in the page language (an unknown word is shown as it is). */
const VALUE_LABELS: Record<string, TranslationKey> = { automatic: 'valAutomatic', manual: 'valManual', petrol: 'valPetrol', diesel: 'valDiesel' };

/** Whole days until a date (never below 0). */
function daysLeft(iso?: string | null): number | null {
  return iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000)) : null;
}

function ListingsContent() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const focus = useFocus();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState('');
  const [templateOpen, setTemplateOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Listing | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const roles = useAdminRoles();
  const canDelete = canUse(roles, ['SUPER_ADMIN', 'ADMIN']);
  const [period, setPeriod] = useState<{ listing: Listing; kind: 'publish' | 'extend' } | null>(null);
  const [pausing, setPausing] = useState<Listing | null>(null);
  const [deleting, setDeleting] = useState<Listing | null>(null);
  const [undoing, setUndoing] = useState<Listing | null>(null);
  const [reason, setReason] = useState('');
  const list = useFocusedList<Listing>('/marketplace/admin/listings', { page, limit: 12, status, sortBy }, focus ? { params: { id: focus }, match: (l) => l.id === focus } : null, page === 1 && !status && !sortBy);

  const move = async (l: Listing, next: string, rejectionReason?: string, days?: number) => {
    if (busy) return;
    const previous = l.status;
    setBusy(l.id);
    list.update(l.id, { status: next });
    try {
      await apiPatch(`/marketplace/admin/listings/${l.id}/status`, { status: next, ...(rejectionReason ? { rejectionReason } : {}), ...(days ? { days } : {}) });
      showToast({ message: t('admStatusChanged') });
      list.reload();
    } catch {
      list.update(l.id, { status: previous });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  // Publishing, republishing and extending all ask for the number of days first.
  const confirmPeriod = async (days: number) => {
    if (!period || busy) return;
    const { listing, kind } = period;
    setBusy(listing.id);
    try {
      if (kind === 'extend') await apiPatch(`/marketplace/admin/listings/${listing.id}/extend`, { days });
      else await apiPatch(`/marketplace/admin/listings/${listing.id}/status`, { status: 'PUBLISHED', days });
      showToast({ message: t('admStatusChanged') });
      list.reload();
    } catch {
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
      setPeriod(null);
    }
  };

  const confirmPause = async () => {
    if (!pausing) return;
    const target = pausing;
    await move(target, 'APPROVED');
    setPausing(null);
  };

  const confirmUndoExtension = async () => {
    if (!undoing || busy) return;
    const target = undoing;
    setBusy(target.id);
    try {
      await apiPatch(`/marketplace/admin/listings/${target.id}/undo-extension`, {});
      showToast({ message: t('admStatusChanged') });
      list.reload();
    } catch {
      showToast({ message: t('admStatusFailed'), tone: 'error' });
      list.reload();
    } finally {
      setBusy(null);
      setUndoing(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting || busy) return;
    const target = deleting;
    setBusy(target.id);
    try {
      await apiDelete(`/marketplace/admin/listings/${target.id}`);
      showToast({ message: t('admDeleted') });
      list.reload();
    } catch {
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
      setDeleting(null);
    }
  };

  const confirmReject = async () => {
    if (!rejecting) return;
    const target = rejecting;
    setRejecting(null);
    await move(target, 'REJECTED', reason.trim() || undefined);
    setReason('');
  };

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader
        title={t('admListingsTitle')}
        subtitle={t('admListingsSub')}
        actions={
          <>
          <Button variant="secondary" onClick={() => setTemplateOpen(true)}>{t('smEditBtn')}</Button>
          <ExportButton<Listing>
            path="/marketplace/admin/listings"
            params={{ status, sortBy }}
            filename="listings"
            columns={[
              { header: t('exRef'), value: (l) => l.id.slice(0, 8).toUpperCase() },
              { header: t('exVehicle'), value: (l) => l.model?.name },
              { header: t('exYear'), value: (l) => l.year },
              { header: t('exPrice'), value: (l) => Number(l.price) },
              { header: t('exMileage'), value: (l) => l.mileage },
              { header: t('exSeller'), value: (l) => l.sellerName },
              { header: t('admPhone'), value: (l) => l.sellerPhone, phone: true },
              { header: t('admFilterStatus'), value: (l) => l.status },
            ]}
          />
          </>
        }
      />
      {focus ? <FocusBanner ready={!list.loading} missing={list.missing} /> : null}
      <FilterBar>
        <select suppressHydrationWarning aria-label={t('admFilterStatus')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={filterControl}>
          <option value="">{t('admFilterAllStatuses')}</option>
          {Object.keys(STATUS.listing).map((s) => <option key={s} value={s}>{t(STATUS.listing[s].label)}</option>)}
        </select>
        <select suppressHydrationWarning aria-label={t('admSortBy')} value={sortBy} onChange={(e) => { setSortBy(e.target.value); setPage(1); }} className={filterControl}>
          <option value="">{t('mkSortNewest')}</option>
          <option value="interest">{t('admSortInterest')}</option>
        </select>
        {status || sortBy ? (
          <button type="button" onClick={() => { setStatus(''); setSortBy(''); setPage(1); }} className="inline-flex items-center gap-1 text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">
            <CloseIcon width={14} height={14} />{t('admClearFilters')}
          </button>
        ) : null}
      </FilterBar>
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(list.total))}</p> : null}

      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <ul className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.items.map((l) => (
            <li key={l.id} className={`flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm ${l.id === focus ? FOCUS_CARD : ''}`}>
              <div className="relative aspect-[16/10] max-h-64 overflow-hidden bg-slate-100">
                {/* The photo opens the full review, like the "Review details" button. */}
                <button type="button" onClick={() => setReviewing(l.id)} aria-label={`${t('admReviewBtn')}: ${l.model?.name ?? ''} ${l.year}`} className="group absolute inset-0 z-0 block cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink">
                  <span className="pointer-events-none absolute inset-0 z-10 bg-black/0 transition group-hover:bg-black/10" aria-hidden="true" />
                </button>
                {l.images[0]?.url ? (
                  // Seller photos come from arbitrary hosts, so next/image's remotePatterns can't be known.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={l.images[0].url} alt={l.model?.name ?? ''} loading="lazy" referrerPolicy="no-referrer" className="pointer-events-none absolute inset-0 -z-0 h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center text-slate-400"><span className="flex flex-col items-center gap-1 text-sm font-semibold"><CarIcon width={40} height={40} strokeWidth={1.2} />{t('admNoPhotos')}</span></div>
                )}
                <span className="pointer-events-none absolute start-3 top-3 z-20"><StatusBadge kind="listing" status={l.status} /></span>
              </div>
              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-extrabold text-brand-ink">{l.model?.name ?? '—'}</h2>
                    <p className="text-sm text-muted" dir="ltr" style={{ textAlign: 'start' }}>{l.year} · {t('admMileage').replace('{n}', formatNumber(l.mileage, locale))}</p>
                  </div>
                  <p className="shrink-0 text-xl text-brand-ink" dir="ltr"><PriceText value={formatPrice(l.price, locale)} /></p>
                </div>
                <p className="mt-2 text-sm text-muted">{[...[l.transmission, l.fuelType].filter(Boolean).map((v) => { const k = VALUE_LABELS[v.trim().toLowerCase()]; return k ? t(k) : v; }), ...conditionLabels(l.condition, t)].join(' · ')}</p>
                {l.description ? <p className="mt-2 line-clamp-2 text-sm text-brand-ink/80" title={l.description}>{l.description}</p> : null}
                {l.status === 'REJECTED' && l.rejectionReason ? <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{l.rejectionReason}</p> : null}
                {/* Name, phone and date are separate pieces with their own direction, so Arabic and Latin text never mix into one line. */}
                <div className="mt-3 space-y-0.5 text-xs text-muted">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <span>{t('admSeller')}: <bdi className="font-semibold text-brand-ink">{l.sellerName || l.seller?.fullName || '—'}</bdi></span>
                    {l.sellerPhone || l.seller?.phone ? <bdi dir="ltr">{l.sellerPhone || l.seller?.phone}</bdi> : null}
                  </p>
                  <p>{formatDateTime(l.createdAt, locale, false)}</p>
                </div>

                {l.interestCount !== undefined ? <p className="mt-2 text-xs font-semibold text-brand-ink">{t('admInterestLine').replace('{n}', String(l.interestCount))}</p> : null}
                {l.status === 'PUBLISHED' && l.expiresAt ? <p className="mt-2 text-xs font-semibold text-brand-ink">{t('admExpiresLine').replace('{date}', formatDateTime(l.expiresAt, locale, false)).replace('{n}', String(daysLeft(l.expiresAt)))}</p> : null}

                {/* What to do next comes first (solid), then the review button, then the rare actions in the menu. */}
                {/* The outer box keeps a gap above the divider however tall the card is. */}
                <div className="mt-auto pt-4">
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  {l.status === 'PENDING_REVIEW' ? (
                    <>
                      <button type="button" disabled={busy === l.id} onClick={() => void move(l, 'APPROVED')} className="rounded-lg bg-brand-lime px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admApprove')}</button>
                      <button type="button" disabled={busy === l.id} onClick={() => setRejecting(l)} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700 disabled:opacity-60">{t('admReject')}</button>
                    </>
                  ) : null}
                  {l.status === 'APPROVED' ? <button type="button" disabled={busy === l.id} onClick={() => setPeriod({ listing: l, kind: 'publish' })} className="rounded-lg bg-brand-lime px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admPublish')}</button> : null}
                  {l.status === 'REJECTED' ? <button type="button" disabled={busy === l.id} onClick={() => void move(l, 'APPROVED')} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admApprove')}</button> : null}
                  {l.status === 'PUBLISHED' ? (
                    <>
                      <button type="button" disabled={busy === l.id} onClick={() => void move(l, 'SOLD')} className="rounded-lg bg-brand-ink px-3.5 py-2 text-sm font-bold text-brand-bone transition hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admMarkSold')}</button>
                      <button type="button" disabled={busy === l.id} onClick={() => setPeriod({ listing: l, kind: 'extend' })} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admExtend')}</button>
                    </>
                  ) : null}
                  {l.status === 'SOLD' ? <button type="button" disabled={busy === l.id} onClick={() => void move(l, 'PUBLISHED')} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admUndoSold')}</button> : null}
                  {l.status === 'EXPIRED' ? <button type="button" disabled={busy === l.id} onClick={() => setPeriod({ listing: l, kind: 'publish' })} className="rounded-lg bg-brand-lime px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admRepublish')}</button> : null}
                  <button type="button" onClick={() => setReviewing(l.id)} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admReviewBtn')}</button>
                  <SellerMessageButton listing={l} />
                  <span className="ms-auto">
                    <ListingMoreMenu
                      disabled={busy === l.id}
                      items={[
                        ...(l.status === 'PUBLISHED' && l.statusHistory?.[0]?.note?.startsWith('Extended by ') ? [{ label: t('admUndoExtend'), onSelect: () => setUndoing(l) }] : []),
                        ...(l.status === 'PUBLISHED' ? [{ label: t('admPause'), onSelect: () => setPausing(l) }] : []),
                        ...(canDelete ? [{ label: t('admDelete'), onSelect: () => setDeleting(l), danger: true }] : []),
                      ]}
                    />
                  </span>
                </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>

      {templateOpen ? <ConfirmationTemplateDialog kind="seller" onClose={() => setTemplateOpen(false)} /> : null}
      {reviewing && list.items.find((x) => x.id === reviewing) ? (
        <ListingReviewDialog
          listing={list.items.find((x) => x.id === reviewing) as Listing}
          busy={busy === reviewing}
          onClose={() => setReviewing(null)}
          onApprove={() => { const l = list.items.find((x) => x.id === reviewing); if (l) void move(l, 'APPROVED'); }}
          onReject={() => { const l = list.items.find((x) => x.id === reviewing); setReviewing(null); if (l) setRejecting(l); }}
        />
      ) : null}

      {period ? (
        <ListingDurationDialog
          title={period.kind === 'extend' ? t('admDurationExtend') : t('admDurationPublish')}
          confirmLabel={period.kind === 'extend' ? t('admExtend') : t('admPublish')}
          busy={busy === period.listing.id}
          onConfirm={(days) => void confirmPeriod(days)}
          onClose={() => setPeriod(null)}
        />
      ) : null}
      {undoing ? <ConfirmDialog title={t('admUndoExtendTitle')} message={t('admUndoExtendAsk')} confirmLabel={t('admUndoExtend')} busy={busy === undoing.id} onConfirm={() => void confirmUndoExtension()} onClose={() => setUndoing(null)} /> : null}
      {pausing ? <ConfirmDialog title={t('admPauseTitle')} message={t('admPauseAsk')} confirmLabel={t('admPause')} busy={busy === pausing.id} onConfirm={() => void confirmPause()} onClose={() => setPausing(null)} /> : null}
      {deleting ? <ConfirmDialog title={t('admDeleteTitle')} message={t('admDeleteAsk')} confirmLabel={t('admDelete')} tone="danger" busy={busy === deleting.id} onConfirm={() => void confirmDelete()} onClose={() => setDeleting(null)} /> : null}

      {rejecting ? (
        <Modal title={t('admRejectTitle')} onClose={() => { setRejecting(null); setReason(''); }}>
          <form onSubmit={(e) => { e.preventDefault(); void confirmReject(); }} className="space-y-4 px-6 py-5">
            <p className="font-bold text-brand-ink">{rejecting.model?.name} · {rejecting.year}</p>
            <div>
              <label htmlFor="reject-reason" className="text-sm font-bold text-brand-ink">{t('admRejectReason')}</label>
              <textarea suppressHydrationWarning id="reject-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus className="mt-1.5 w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40" />
            </div>
            <button type="submit" className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-red-700 font-semibold text-white transition hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">{t('admRejectConfirm')}</button>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

export default function AdminListingsPage() {
  return (
    <Suspense fallback={null}>
      <ListingsContent />
    </Suspense>
  );
}
