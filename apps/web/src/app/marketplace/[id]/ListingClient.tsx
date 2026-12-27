'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { formatDateTime, formatNumber, formatPrice } from '@/lib/format';
import { siteConfig } from '@/lib/site-config';
import { listingUrl } from '@/lib/site-url';
import { whatsappLink } from '@/lib/whatsapp';
import CompareCarButton from '@/components/CompareCarButton';
import { showToast } from '@/lib/toast';
import type { TranslationKey } from '@/lib/i18n';
import { colorKey } from '@/lib/car-colors';
import { listingPlace } from '@/lib/governorates';
import { conditionLabels } from '@/lib/car-condition';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import PhotoLightbox from '@/components/PhotoLightbox';
import PriceText from '@/components/PriceText';
import InspectionBadge from '@/components/InspectionBadge';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Feedback';
import CarInterest from '@/components/CarInterest';
import { ArrowIcon, CarIcon, FuelIcon, GaugeIcon, MailIcon, PhoneIcon, TransmissionIcon } from '@/components/ui/Icons';

type Listing = {
  id: string;
  year: number;
  price: string | number;
  mileage: number;
  transmission: string;
  fuelType: string;
  condition: string;
  description?: string | null;
  status: string;
  publishedAt?: string | null;
  inspectionReportUrl?: string | null;
  color?: string | null;
  inspectionGovernorate?: string | null;
  trafficUnit?: string | null;
  trimLevel?: string | null;
  inspectionAddress?: string | null;
  model?: { name: string } | null;
  images: { id: string; url: string }[];
};
type State = { status: 'loading' } | { status: 'missing' } | { status: 'error' } | { status: 'ready'; listing: Listing };

const VALUE_LABELS: Record<string, TranslationKey> = {
  automatic: 'valAutomatic',
  manual: 'valManual',
  petrol: 'valPetrol',
  gasoline: 'valPetrol',
  diesel: 'valDiesel',
  hybrid: 'valHybrid',
  electric: 'valElectric',
};

function WhatsAppGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.6.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.1 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.900 11.900 0 0 0 4.600 4c1.700.7 2.400.8 3.200.7a2.700 2.700 0 0 0 1.800-1.300 2.200 2.200 0 0 0 .2-1.300c-.1-.1-.3-.2-.6-.3z" />
    </svg>
  );
}

function MarketplaceDetail() {
  const { t, locale } = useLocale();
  const id = String(useParams()?.id ?? '');
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [photo, setPhoto] = useState(0);
  const [viewer, setViewer] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet<Listing>(`/marketplace/listings/${encodeURIComponent(id)}`)
      .then((listing) => alive && setState({ status: 'ready', listing: { ...listing, images: listing.images ?? [] } }))
      .catch((err) => alive && setState({ status: /"statusCode":404/.test(err instanceof Error ? err.message : '') ? 'missing' : 'error' }));
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  const label = (v?: string) => {
    if (!v) return '';
    const k = VALUE_LABELS[v.trim().toLowerCase()];
    return k ? t(k) : v;
  };

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  const shell = (children: React.ReactNode) => <div className="container-xl py-8 md:py-12">{children}</div>;
  const back = (
    <Link href="/marketplace" className="inline-flex items-center gap-2 text-sm font-bold text-brand-ink underline decoration-brand-lime-dark decoration-2 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
      <ArrowIcon width={16} height={16} className="rotate-180 rtl:rotate-0" />
      {t('ldBack')}
    </Link>
  );

  if (state.status === 'loading') {
    return shell(
      <div aria-busy="true">
        {back}
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div>
            <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
            <div className="mt-3 grid grid-cols-5 gap-2">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="aspect-[4/3] rounded-lg" />)}</div>
          </div>
          <div className="space-y-4">
            <Skeleton className="h-9 w-2/3" />
            <Skeleton className="h-10 w-1/2" />
            <Skeleton className="h-40 w-full" />
          </div>
        </div>
      </div>,
    );
  }

  if (state.status !== 'ready') {
    const missing = state.status === 'missing';
    return shell(
      <div>
        {back}
        <div role={missing ? undefined : 'alert'} className="mt-6 rounded-2xl border border-border bg-card px-6 py-14 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-slate-100 text-slate-400" aria-hidden="true"><CarIcon width={28} height={28} /></div>
          <h1 className="mt-4 text-xl font-extrabold text-brand-ink">{missing ? t('ldNotFoundTitle') : t('ldErrorTitle')}</h1>
          {missing ? <p className="mt-1 text-muted">{t('ldNotFoundDesc')}</p> : <Button variant="secondary" className="mt-5" onClick={retry}>{t('mkRetry')}</Button>}
        </div>
      </div>,
    );
  }

  const { listing } = state;
  const title = `${listing.model?.name?.startsWith('Renault') ? listing.model.name : `Renault ${listing.model?.name ?? ''}`.trim()} ${listing.year}`;
  const images = listing.images;
  const current = images[Math.min(photo, Math.max(0, images.length - 1))];
  const sold = listing.status === 'SOLD';
  const specs = [
    { icon: GaugeIcon, name: t('mileage'), value: `${formatNumber(listing.mileage, locale)} ${t('km')}` },
    { icon: TransmissionIcon, name: t('transmission'), value: label(listing.transmission) },
    { icon: FuelIcon, name: t('fuelType'), value: label(listing.fuelType) },
    { icon: CarIcon, name: t('condition'), value: conditionLabels(listing.condition, t).join(' · ') },
    { icon: CarIcon, name: t('year'), value: String(listing.year) },
    { icon: CarIcon, name: t('nlTrim'), value: listing.trimLevel ? t(`trim${listing.trimLevel}` as TranslationKey) : '' },
    { icon: CarIcon, name: t('nlColor'), value: colorKey(listing.color) ? t(colorKey(listing.color) as TranslationKey) : '' },
  ].filter((s) => s.value);
  const reference = listing.id.slice(0, 8).toUpperCase();
  const url = listingUrl(listing.id);
  const priceText = formatPrice(listing.price, locale);
  const reportUrl = listing.inspectionReportUrl || null; // same-origin: /uploads/* is rewritten to the API (next.config.ts)
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      showToast({ message: t('mkLinkCopied') });
    } catch {
      showToast({ message: t('mkLinkCopyFailed'), tone: 'error' });
    }
  };
  const phone = siteConfig.phone;
  const email = siteConfig.email;
  const lightbox = images.map((img, i) => ({ url: img.url, alt: `${title} (${i + 1}/${images.length})` }));

  return shell(
    <div>
      {back}
      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* gallery */}
        <div>
          <button
            type="button"
            disabled={!current}
            onClick={() => setViewer(true)}
            aria-label={t('ldOpenPhoto').replace('{n}', String(photo + 1))}
            className="group relative block aspect-[4/5] max-h-[78vh] w-full cursor-zoom-in overflow-hidden rounded-2xl border border-border bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-default"
          >
            {current ? (
              <>
                <PhotoImage key={current.url} url={current.url} alt={`${title} (${photo + 1}/${images.length})`} sizes="(min-width: 1024px) 55vw, 100vw" priority className="object-contain" />
                <span className="pointer-events-none absolute bottom-3 end-3 inline-flex items-center gap-1.5 rounded-full bg-brand-ink/80 px-3 py-1.5 text-sm font-bold text-brand-bone backdrop-blur">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
                  {t('ldZoom')}
                </span>
                {sold ? <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-red-600 px-4 py-1.5 text-sm font-extrabold text-white shadow">{t('ldSold')}</span> : null}
              </>
            ) : (
              <span className="grid h-full w-full place-items-center bg-brand-ink text-white/30" aria-hidden="true"><CarIcon width={64} height={64} strokeWidth={1.2} /></span>
            )}
          </button>
          {images.length > 1 ? (
            <ul className="mt-3 grid grid-cols-5 gap-2" aria-label={t('ldThumbs')}>
              {images.map((img, i) => (
                <li key={img.id}>
                  <button
                    type="button"
                    onClick={() => setPhoto(i)}
                    onDoubleClick={() => setViewer(true)}
                    aria-label={t('ldPhotoOf').replace('{n}', String(i + 1)).replace('{total}', String(images.length))}
                    aria-current={i === photo}
                    className={`relative block aspect-[4/3] w-full overflow-hidden rounded-lg border-2 bg-black transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${i === photo ? 'border-brand-ink' : 'border-transparent opacity-70 hover:opacity-100'}`}
                  >
                    <PhotoImage url={img.url} alt="" sizes="(min-width: 1024px) 12vw, 20vw" priority={i === 0} className="object-contain" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {/* details */}
        <div>
          <h1 className="font-display text-3xl font-extrabold leading-tight text-brand-ink md:text-4xl">{title}</h1>
          <p className="mt-1 text-sm text-muted">
            {t('ldRef')}: <span className="font-mono font-bold text-brand-ink" dir="ltr">{reference}</span>
            {listing.publishedAt ? <> · {t('ldListed').replace('{date}', formatDateTime(listing.publishedAt, locale, false))}</> : null}
          </p>
          <p className="mt-4 text-4xl text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>
            <PriceText value={priceText} />
          </p>
          <InspectionBadge available={Boolean(reportUrl)} className="mt-3" />

          <div className="mt-4 flex flex-wrap gap-2">
            <a
              href={whatsappLink(t('mkShareMsg').replace('{name}', title).replace('{price}', priceText).replace('{url}', url))}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              <WhatsAppGlyph />{t('mkShareWhatsapp')}
            </a>
            <CompareCarButton listingId={listing.id} label className="h-10 rounded-lg shadow-none" />
            <button type="button" onClick={() => void copyLink()} className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
              {t('mkCopyLink')}
            </button>
          </div>

          {(listing.trafficUnit || listing.inspectionGovernorate) && listing.inspectionAddress ? (
            <p className="mt-4 rounded-xl border border-border bg-card px-4 py-3 text-sm">
              <span className="font-bold text-brand-ink">{t('ldLocation')}: </span>
              <span className="text-brand-ink/90">{listingPlace(listing, locale)} · {listing.inspectionAddress}</span>
            </p>
          ) : null}

          <section aria-labelledby="ld-specs" className="mt-6">
            <h2 id="ld-specs" className="text-sm font-bold text-brand-ink">{t('ldSpecs')}</h2>
            <dl className="mt-2 divide-y divide-border rounded-xl border border-border bg-card text-sm">
              {specs.map((s, i) => (
                <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
                  <dt className="flex items-center gap-2 text-muted"><s.icon width={18} height={18} className="text-brand-ink" />{s.name}</dt>
                  <dd className="text-end font-semibold text-brand-ink">{s.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {listing.description ? (
            <section aria-labelledby="ld-desc" className="mt-6">
              <h2 id="ld-desc" className="text-sm font-bold text-brand-ink">{t('description')}</h2>
              <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-slate-700">{listing.description}</p>
            </section>
          ) : null}

          <section aria-labelledby="ld-report" className="mt-6">
            <h2 id="ld-report" className="text-sm font-bold text-brand-ink">{t('irTitle')}</h2>
            {reportUrl ? (
              <div className="mt-2 rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap gap-2">
                  <a href={reportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center rounded-lg bg-brand-ink px-4 text-sm font-bold text-brand-bone transition hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">{t('irView')}</a>
                  <a href={`${reportUrl}?download=1`} className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('irDownload')}</a>
                </div>
                <p className="mt-3 text-xs text-muted">{t('irDisclaimer')}</p>
              </div>
            ) : (
              <p className="mt-2 rounded-xl border border-dashed border-border bg-slate-50 p-4 text-sm text-muted">{t('irMissingNote')}</p>
            )}
          </section>

          {!sold ? (
            <section aria-labelledby="ld-interested" className="mt-6 rounded-2xl border-2 border-brand-lime bg-brand-lime/15 p-5">
              <h2 id="ld-interested" className="text-lg font-extrabold text-brand-ink">{t('mkInterested')}</h2>
              <p className="mt-1 text-sm text-muted">{t('mkInterestedDesc')}</p>
              <div className="mt-4">
                <CarInterest listingId={listing.id} carName={title} priceText={priceText} />
              </div>
            </section>
          ) : null}

          {(phone || email) && !sold ? (
            <section aria-labelledby="ld-contact" className="mt-6 rounded-2xl bg-brand-ink p-5 text-brand-bone">
              <h2 id="ld-contact" className="text-lg font-extrabold">{t('ldContactTitle')}</h2>
              <p className="mt-1 text-sm text-brand-bone/80">{t('ldContactDesc')}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                {phone ? (
                  <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-lime px-5 font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-lime">
                    <PhoneIcon width={18} height={18} />{t('ldCall')}
                  </a>
                ) : null}
                {email ? (
                  <a href={`mailto:${email}?subject=${encodeURIComponent(`${title} (${reference})`)}`} className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/30 px-5 font-semibold text-brand-bone transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-lime">
                    <MailIcon width={18} height={18} />{t('ldMail')}
                  </a>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {viewer && images.length > 0 ? <PhotoLightbox photos={lightbox} index={Math.min(photo, images.length - 1)} onIndex={setPhoto} onClose={() => setViewer(false)} /> : null}
    </div>,
  );
}

/**
 * `useParams` is read on the server while the page is prepared, so the page must sit inside a Suspense boundary
 * (Cache Components requires it). Without one, the server HTML and the first client render disagree and React reports a hydration error.
 */
export default function MarketplaceDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="container-xl py-8 md:py-12" aria-busy="true">
          <Skeleton className="h-5 w-48" />
          <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
            <div className="space-y-4">
              <Skeleton className="h-9 w-2/3" />
              <Skeleton className="h-10 w-1/2" />
              <Skeleton className="h-40 w-full" />
            </div>
          </div>
        </div>
      }
    >
      <MarketplaceDetail />
    </Suspense>
  );
}
