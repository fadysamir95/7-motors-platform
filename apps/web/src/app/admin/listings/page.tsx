'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiPatch } from '@/lib/api';
import { formatDateTime, formatNumber, formatPrice } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import PriceText from '@/components/PriceText';
import ListingReviewDialog from '@/components/admin/ListingReviewDialog';
import { FilterBar, ListState, PageHeader, Pager, StatusBadge, StatusSelect, filterControl } from '@/components/admin/kit';
import { CarIcon, CloseIcon } from '@/components/ui/Icons';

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
  rejectionReason?: string | null;
  createdAt: string;
  model?: { name: string } | null;
  seller?: { fullName?: string | null; phone?: string | null } | null;
  images: { id: string; url: string }[];
};

const NEXT: Record<string, string[]> = {
  PENDING_REVIEW: ['APPROVED', 'REJECTED'],
  APPROVED: ['PUBLISHED', 'REJECTED'],
  PUBLISHED: ['SOLD', 'EXPIRED', 'REJECTED'],
  REJECTED: ['APPROVED'],
  // Not dead ends: "sold" by mistake goes back to published, an expired listing can be published again.
  SOLD: ['PUBLISHED'],
  EXPIRED: ['PUBLISHED'],
};

function ListingsContent() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Listing | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const list = useAdminList<Listing>('/marketplace/admin/listings', { page, limit: 12, status });

  const move = async (l: Listing, next: string, rejectionReason?: string) => {
    if (busy) return;
    const previous = l.status;
    setBusy(l.id);
    list.update(l.id, { status: next });
    try {
      await apiPatch(`/marketplace/admin/listings/${l.id}/status`, { status: next, ...(rejectionReason ? { rejectionReason } : {}) });
      showToast({ message: t('admStatusChanged') });
      list.reload();
    } catch {
      list.update(l.id, { status: previous });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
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
      <PageHeader title={t('admListingsTitle')} subtitle={t('admListingsSub')} />
      <FilterBar>
        <select suppressHydrationWarning aria-label={t('admFilterStatus')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={filterControl}>
          <option value="">{t('admFilterAllStatuses')}</option>
          {Object.keys(STATUS.listing).map((s) => <option key={s} value={s}>{t(STATUS.listing[s].label)}</option>)}
        </select>
        {status ? (
          <button type="button" onClick={() => { setStatus(''); setPage(1); }} className="inline-flex items-center gap-1 text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">
            <CloseIcon width={14} height={14} />{t('admClearFilters')}
          </button>
        ) : null}
      </FilterBar>
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(list.total))}</p> : null}

      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <ul className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.items.map((l) => (
            <li key={l.id} className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <div className="relative aspect-[16/10] bg-slate-100">
                {l.images[0]?.url ? (
                  // Seller photos come from arbitrary hosts, so next/image's remotePatterns can't be known.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={l.images[0].url} alt={l.model?.name ?? ''} loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center text-slate-400"><span className="flex flex-col items-center gap-1 text-sm font-semibold"><CarIcon width={40} height={40} strokeWidth={1.2} />{t('admNoPhotos')}</span></div>
                )}
                <span className="absolute start-3 top-3"><StatusBadge kind="listing" status={l.status} /></span>
              </div>
              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-extrabold text-brand-ink">{l.model?.name ?? '—'}</h2>
                    <p className="text-sm text-muted" dir="ltr" style={{ textAlign: 'start' }}>{l.year} · {t('admMileage').replace('{n}', formatNumber(l.mileage, locale))}</p>
                  </div>
                  <p className="shrink-0 text-xl text-brand-ink" dir="ltr"><PriceText value={formatPrice(l.price, locale)} /></p>
                </div>
                <p className="mt-2 text-sm text-muted">{[l.transmission, l.fuelType, l.condition].filter(Boolean).join(' · ')}</p>
                {l.description ? <p className="mt-2 line-clamp-2 text-sm text-brand-ink/80" title={l.description}>{l.description}</p> : null}
                {l.status === 'REJECTED' && l.rejectionReason ? <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{l.rejectionReason}</p> : null}
                <p className="mt-3 text-xs text-muted">
                  {t('admSeller')}: <span className="font-semibold text-brand-ink">{l.seller?.fullName || '—'}</span>
                  {l.sellerPhone || l.seller?.phone ? <span dir="ltr"> · {l.sellerPhone || l.seller?.phone}</span> : null} · {formatDateTime(l.createdAt, locale, false)}
                </p>

                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <button type="button" onClick={() => setReviewing(l.id)} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{t('admReviewBtn')}</button>
                  {l.status === 'PENDING_REVIEW' ? (
                    <>
                      <button type="button" disabled={busy === l.id} onClick={() => void move(l, 'APPROVED')} className="rounded-lg bg-brand-lime px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admApprove')}</button>
                      <button type="button" disabled={busy === l.id} onClick={() => setRejecting(l)} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700 disabled:opacity-60">{t('admReject')}</button>
                    </>
                  ) : l.status === 'APPROVED' ? (
                    <button type="button" disabled={busy === l.id} onClick={() => void move(l, 'PUBLISHED')} className="rounded-lg bg-brand-lime px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admPublish')}</button>
                  ) : l.status === 'SOLD' || l.status === 'EXPIRED' ? (
                    <button type="button" disabled={busy === l.id} onClick={() => void move(l, 'PUBLISHED')} className="rounded-lg border border-border px-3.5 py-2 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{l.status === 'SOLD' ? t('admUndoSold') : t('admRepublish')}</button>
                  ) : null}
                  <span className="ms-auto">
                    <StatusSelect kind="listing" value={l.status} options={(NEXT[l.status] ?? []).filter((s) => s !== 'REJECTED')} disabled={busy === l.id} label={`${t('admFilterStatus')}: ${l.model?.name ?? ''}`} onChange={(next) => void move(l, next)} />
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>

      {reviewing && list.items.find((x) => x.id === reviewing) ? (
        <ListingReviewDialog
          listing={list.items.find((x) => x.id === reviewing) as Listing}
          busy={busy === reviewing}
          onClose={() => setReviewing(null)}
          onApprove={() => { const l = list.items.find((x) => x.id === reviewing); if (l) void move(l, 'APPROVED'); }}
          onReject={() => { const l = list.items.find((x) => x.id === reviewing); setReviewing(null); if (l) setRejecting(l); }}
        />
      ) : null}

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
