'use client';
import { useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import PhotoImage from '@/components/PhotoImage';
import PhotoLightbox from '@/components/PhotoLightbox';
import PriceText from '@/components/PriceText';
import { StatusBadge } from '@/components/admin/kit';
import { colorKey } from '@/lib/car-colors';
import { conditionLabels } from '@/lib/car-condition';
import { listingPlace } from '@/lib/governorates';
import { formatDateTime, formatNumber, formatPrice } from '@/lib/format';
import type { TranslationKey } from '@/lib/i18n';

export type ReviewListing = {
  id: string;
  status: string;
  year: number;
  price: string | number;
  mileage: number;
  transmission: string;
  fuelType: string;
  condition: string;
  description?: string | null;
  rejectionReason?: string | null;
  inspectionReportUrl?: string | null;
  inspectionReportName?: string | null;
  color?: string | null;
  sellerPhone?: string | null;
  sellerName?: string | null;
  expiresAt?: string | null;
  inspectionGovernorate?: string | null;
  trafficUnit?: string | null;
  trimLevel?: string | null;
  inspectionAddress?: string | null;
  createdAt: string;
  model?: { name: string } | null;
  seller?: { fullName?: string | null; phone?: string | null } | null;
  images: { id: string; url: string }[];
};

/**
 * Everything the seller submitted, on one screen, so staff can decide without opening the public page: every photo
 * (tap one for the full-screen viewer), all the specs, the whole description, the inspection report and who sent it.
 * The approve/reject buttons are the same actions as on the card (the parent runs them).
 */
export default function ListingReviewDialog({ listing: l, busy, onClose, onApprove, onReject }: { listing: ReviewListing; busy: boolean; onClose: () => void; onApprove: () => void; onReject: () => void }) {
  const { t, locale } = useLocale();
  const [photo, setPhoto] = useState(0);
  const [viewer, setViewer] = useState(false);
  const photos = l.images ?? [];
  const current = photos[Math.min(photo, photos.length - 1)];
  const rows: [string, React.ReactNode][] = [
    [t('model'), l.model?.name ?? '—'],
    [t('year'), <span key="y" dir="ltr">{l.year}</span>],
    [t('askingPrice'), <span key="p" dir="ltr"><PriceText value={formatPrice(l.price, locale)} /></span>],
    [t('mileage'), t('admMileage').replace('{n}', formatNumber(l.mileage, locale))],
    [t('transmission'), l.transmission || '—'],
    [t('fuelType'), l.fuelType || '—'],
    [t('condition'), conditionLabels(l.condition, t).join(' · ') || '—'],
    [t('nlTrim'), l.trimLevel ? t(`trim${l.trimLevel}` as TranslationKey) : '—'],
    [t('nlColor'), colorKey(l.color) ? t(colorKey(l.color) as TranslationKey) : '—'],
    [t('admSellerName'), l.sellerName || '—'],
    [t('ldLocation'), [listingPlace(l, locale), l.inspectionAddress].filter(Boolean).join(' · ') || '—'],
    [t('admSellerPhone'), l.sellerPhone ? <a key="sp" href={`tel:${l.sellerPhone}`} dir="ltr" className="underline underline-offset-4">{l.sellerPhone}</a> : '—'],
    [t('admSeller'), [l.seller?.fullName, l.seller?.phone].filter(Boolean).join(' · ') || '—'],
    ...(l.status === 'PUBLISHED' && l.expiresAt ? ([[t('admExpiresOn'), formatDateTime(l.expiresAt, locale, false)]] as [string, React.ReactNode][]) : []),
    [t('admSubmittedOn'), formatDateTime(l.createdAt, locale, false)],
  ];

  return (
    <Modal title={t('admReviewTitle')} size="lg" onClose={onClose}>
      <div className="space-y-5 px-6 py-5">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge kind="listing" status={l.status} />
          {l.rejectionReason ? <p className="rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-800">{l.rejectionReason}</p> : null}
        </div>

        <section aria-label={t('admPhotosTitle').replace('{n}', String(photos.length))}>
          <h3 className="text-sm font-bold text-brand-ink">{t('admPhotosTitle').replace('{n}', String(photos.length))}</h3>
          {photos.length === 0 ? (
            <p className="mt-2 text-sm text-muted">{t('admNoPhotos')}</p>
          ) : (
            <>
              <button type="button" onClick={() => setViewer(true)} className="relative mt-2 block aspect-[16/10] w-full overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
                <PhotoImage url={current.url} alt={`${l.model?.name ?? ''} ${photo + 1}`} sizes="(min-width: 768px) 700px, 100vw" className="object-contain" />
              </button>
              <ul className="mt-2 grid grid-cols-5 gap-2">
                {photos.map((p, i) => (
                  <li key={p.id}>
                    <button type="button" aria-pressed={i === photo} aria-label={`${t('nlPhotoN').replace('{n}', String(i + 1))}`} onClick={() => setPhoto(i)} className={`relative block aspect-square w-full overflow-hidden rounded-lg border-2 bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-ink ${i === photo ? 'border-brand-ink' : 'border-transparent'}`}>
                      <PhotoImage url={p.url} alt="" sizes="120px" className="object-cover" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-3 border-b border-border py-1.5">
              <dt className="text-muted">{k}</dt>
              <dd className="text-end font-bold text-brand-ink">{v}</dd>
            </div>
          ))}
        </dl>

        <section>
          <h3 className="text-sm font-bold text-brand-ink">{t('description')}</h3>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-brand-ink/90">{l.description?.trim() || '—'}</p>
        </section>

        <section>
          <h3 className="text-sm font-bold text-brand-ink">{t('nlReportTitle').replace(/\s*\(.*\)\s*$/, '')}</h3>
          {l.inspectionReportUrl ? (
            <p className="mt-1 flex flex-wrap items-center gap-3 text-sm">
              <a href={l.inspectionReportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-lg bg-brand-ink px-4 font-bold text-brand-bone transition hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{t('irView')}</a>
              {l.inspectionReportName ? <span className="text-muted" dir="ltr">{l.inspectionReportName}</span> : null}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted">{t('admNoReport')}</p>
          )}
        </section>

        {l.status === 'PENDING_REVIEW' ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <button type="button" disabled={busy} onClick={onApprove} className="rounded-lg bg-brand-lime px-4 py-2 text-sm font-bold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">{t('admApprove')}</button>
            <button type="button" disabled={busy} onClick={onReject} className="rounded-lg border border-border px-4 py-2 text-sm font-bold text-red-700 transition hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700 disabled:opacity-60">{t('admReject')}</button>
          </div>
        ) : null}
      </div>
      {viewer && photos.length > 0 ? <PhotoLightbox photos={photos.map((p, i) => ({ url: p.url, alt: `${l.model?.name ?? ''} ${i + 1}` }))} index={Math.min(photo, photos.length - 1)} onIndex={setPhoto} onClose={() => setViewer(false)} /> : null}
    </Modal>
  );
}
