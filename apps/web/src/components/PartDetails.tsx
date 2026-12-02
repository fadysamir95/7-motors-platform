'use client';
import Link from 'next/link';
import { useState } from 'react';
import { partUrl } from '@/lib/site-url';
import NotifyMe from '@/components/NotifyMe';
import PhotoImage from '@/components/PhotoImage';
import { useLocale } from '@/components/LocaleProvider';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import CarLoader from '@/components/ui/CarLoader';
import PriceTag from '@/components/PriceTag';
import EnglishName from '@/components/EnglishName';
import CountryOrigin from '@/components/CountryOrigin';
import { partName } from '@/lib/part-name';
import { ArrowIcon, CartIcon, CheckIcon, PartsIcon } from '@/components/ui/Icons';

export type PartProduct = {
  id: string;
  sku: string;
  partCode?: string | null;
  oemReference?: string | null;
  brand?: string | null;
  countryOfOrigin?: string | null;
  price: string | number;
  salePrice?: string | number | null;
  translations?: { locale: string; name: string; description?: string | null }[];
  images?: { url: string }[];
  inventory?: { stock: number; reserved?: number } | null;
  compatibility?: { model?: { name: string } | null; years?: { year: number }[] }[];
};

const MAX_QTY = 99;

/** Collapses [2012, 2013, 2014, 2018] into "2012–2014, 2018". */
function yearRanges(years: number[]): string {
  const sorted = [...new Set(years)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return parts.join(', ');
}

/** A link that opens WhatsApp with the part's name and its page address, ready to send to anyone. */
function WhatsAppShare({ id, name }: { id: string; name: string }) {
  const { t } = useLocale();
  const href = `https://wa.me/?text=${encodeURIComponent(`${name}\n${partUrl(id)}`)}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
        <path d="M16 6l-4-4-4 4M12 2v13" />
      </svg>
      {t('ptShare')}
    </a>
  );
}

/**
 * Everything about one part that a card has no room for: gallery, price, add to cart with a quantity, description,
 * specifications, compatible vehicles and a WhatsApp share link. It is the body of the details pop-up and of the
 * part's own page (/parts/[id]).
 */
export default function PartDetails({
  product,
  category,
  adding,
  added,
  onAdd,
  titleId,
  closeButton,
  pageHref,
  onPageLink,
  titleAs: Title = 'h2',
}: {
  product: PartProduct;
  category?: string | null;
  adding: boolean;
  added: boolean;
  onAdd: (quantity: number) => void;
  titleId: string;
  /** The pop-up puts its close button here. */
  closeButton?: React.ReactNode;
  /** The pop-up links to the part's own page. */
  pageHref?: string;
  /** Called when that link is used, so the pop-up can close: a modal left open would block the page it leads to. */
  onPageLink?: () => void;
  titleAs?: 'h1' | 'h2';
}) {
  const { t, locale } = useLocale();
  const [photo, setPhoto] = useState(0);
  const [quantity, setQuantity] = useState(1);

  const tr = product.translations?.find((x) => x.locale === locale) ?? product.translations?.[0];
  const name = partName(product.translations, product.sku);
  const description = tr?.description?.trim();
  const images = product.images ?? [];
  const available = product.inventory ? Math.max(0, product.inventory.stock - (product.inventory.reserved ?? 0)) : 0;
  const inStock = available > 0;
  const maxQty = Math.min(MAX_QTY, Math.max(1, available));
  const go = (step: number) => setPhoto((i) => (i + step + images.length) % images.length);

  const specs: { label: string; value: React.ReactNode }[] = [
    ...(product.brand ? [{ label: t('pdBrand'), value: product.brand }] : []),
    ...(category ? [{ label: t('pdCategory'), value: category }] : []),
    ...(product.partCode ? [{ label: t('partsCode'), value: <span dir="ltr">{product.partCode}</span> }] : []),
    ...(product.oemReference ? [{ label: t('pdOem'), value: <span dir="ltr">{product.oemReference}</span> }] : []),
    { label: t('pdSku'), value: <span dir="ltr">{product.sku}</span> },
  ];

  // Models that fit for the same years are listed together, so a part that fits everything reads as one line.
  const compatGroups = Object.values(
    (product.compatibility ?? [])
      .filter((c) => c.model?.name)
      .reduce<Record<string, { years: string; names: string[] }>>((groups, c) => {
        const years = yearRanges((c.years ?? []).map((y) => y.year));
        (groups[years] ??= { years, names: [] }).names.push(c.model!.name);
        return groups;
      }, {}),
  );

  return (
    <div className="relative grid gap-0 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {closeButton}

      {/* gallery */}
      <div className="bg-slate-100 p-4 md:p-5">
        <div
          className="relative aspect-square overflow-hidden rounded-2xl bg-card"
          tabIndex={images.length > 1 ? 0 : undefined}
          onKeyDown={(e) => {
            if (images.length < 2) return;
            // Arrow keys follow the reading direction: in Arabic the right arrow goes back.
            const forward = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
            const back = forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
            if (e.key === forward) { e.preventDefault(); go(1); }
            if (e.key === back) { e.preventDefault(); go(-1); }
          }}
        >
          {images[photo]?.url ? (
            <PhotoImage url={images[photo].url} alt={name} sizes="(min-width: 768px) 45vw, 100vw" className="object-contain" />
          ) : (
            <div className="grid h-full w-full place-items-center text-slate-400" role="img" aria-label={t('partsNoImage')}>
              <PartsIcon width={72} height={72} strokeWidth={1.1} />
            </div>
          )}
          {images.length > 1 ? (
            <>
              {[-1, 1].map((step) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => go(step)}
                  aria-label={step === 1 ? t('pdNextPhoto') : t('pdPrevPhoto')}
                  className={`absolute top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-brand-bone/90 text-brand-ink shadow transition hover:bg-brand-bone focus-visible:outline-2 focus-visible:outline-brand-ink ${step === 1 ? 'end-2' : 'start-2'}`}
                >
                  <ArrowIcon width={16} height={16} className={step === 1 ? '' : 'rotate-180'} />
                </button>
              ))}
              <span className="absolute bottom-2 end-2 rounded-full bg-brand-ink/70 px-2.5 py-0.5 text-xs font-bold text-brand-bone" dir="ltr">{photo + 1} / {images.length}</span>
            </>
          ) : null}
        </div>
        {images.length > 1 ? (
          <ul className="mt-3 grid grid-cols-5 gap-2">
            {images.map((img, i) => (
              <li key={img.url + i}>
                <button
                  type="button"
                  onClick={() => setPhoto(i)}
                  aria-label={t('pdPhoto').replace('{n}', String(i + 1))}
                  aria-current={i === photo}
                  className={`relative block aspect-square w-full overflow-hidden rounded-lg border-2 bg-card transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${i === photo ? 'border-brand-ink' : 'border-transparent opacity-70 hover:opacity-100'}`}
                >
                  <PhotoImage url={img.url} alt="" sizes="96px" className="object-cover" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* info */}
      <div className="flex flex-col p-5 md:p-6">
        <div className="flex flex-wrap items-center gap-2 pe-12">
          <Badge tone={inStock ? 'green' : 'red'}>{inStock ? t('available') : t('outOfStock')}</Badge>
          {inStock && available <= 5 ? <span className="text-sm font-semibold text-red-700">{t('pdStockLeft').replace('{n}', String(available))}</span> : null}
        </div>
        <Title id={titleId} className="mt-3 text-2xl font-extrabold leading-snug text-brand-ink">{name}</Title>
        <EnglishName translations={product.translations} />
        <CountryOrigin value={product.countryOfOrigin} size="md" className="mt-3" />
        <p className="mt-3 text-3xl text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>
          <PriceTag product={product} />
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center rounded-xl border border-border bg-card">
            <button
              type="button"
              aria-label={t('cartDec')}
              disabled={quantity <= 1 || !inStock}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="grid h-11 w-11 place-items-center rounded-xl text-brand-ink transition hover:bg-brand-ink/10 focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
            </button>
            <span className="min-w-10 text-center font-extrabold text-brand-ink" aria-live="polite">{quantity}</span>
            <button
              type="button"
              aria-label={t('cartInc')}
              disabled={quantity >= maxQty || !inStock}
              onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
              className="grid h-11 w-11 place-items-center rounded-xl text-brand-ink transition hover:bg-brand-ink/10 focus-visible:outline-2 focus-visible:outline-brand-ink disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
            </button>
          </div>
          <Button
            className={`min-w-0 flex-1 whitespace-nowrap py-3 ${added ? 'bg-brand-ink text-brand-bone hover:bg-brand-ink' : ''}`}
            disabled={!inStock || adding}
            aria-busy={adding}
            onClick={() => onAdd(quantity)}
          >
            {adding ? (
              <>
                <CarLoader size="xs" className="[&>svg]:w-9" />
                {t('cartAdding')}
              </>
            ) : added ? (
              <>
                <CheckIcon width={18} height={18} className="text-brand-lime" />
                {t('cartAddedShort')}
              </>
            ) : (
              <>
                <CartIcon width={18} height={18} />
                {t('addToCart')}
              </>
            )}
          </Button>
        </div>

        {!inStock ? <NotifyMe productId={product.id} /> : null}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <WhatsAppShare id={product.id} name={name} />
          {pageHref ? (
            <Link href={pageHref} onClick={onPageLink} className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-bold text-brand-ink underline underline-offset-4 hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">
              {t('ptOpenPage')}
            </Link>
          ) : null}
        </div>

        {description ? (
          <div className="mt-4">
            <h3 className="text-sm font-bold text-brand-ink">{t('pdDescription')}</h3>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted">{description}</p>
          </div>
        ) : null}

        <div className="mt-4">
          <h3 className="text-sm font-bold text-brand-ink">{t('pdSpecs')}</h3>
          <dl className="mt-2 divide-y divide-border rounded-xl border border-border bg-card text-sm">
            {specs.map((s) => (
              <div key={s.label} className="flex items-center justify-between gap-4 px-4 py-2.5">
                <dt className="text-muted">{s.label}</dt>
                <dd className="text-end font-semibold text-brand-ink">{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        {compatGroups.length ? (
          <div className="mt-4">
            <h3 className="text-sm font-bold text-brand-ink">{t('pdCompat')}</h3>
            <div className="mt-2 space-y-3">
              {compatGroups.map((g) => (
                <div key={g.years || 'all'}>
                  {g.years ? <p className="text-xs font-semibold text-muted" dir="ltr" style={{ textAlign: 'start' }}>{g.years}</p> : null}
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {g.names.map((n) => (
                      <li key={n} className="rounded-lg border border-border bg-card px-2.5 py-1 text-sm font-bold text-brand-ink" dir="ltr">{n.replace(/^Renault\s+/i, '')}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
