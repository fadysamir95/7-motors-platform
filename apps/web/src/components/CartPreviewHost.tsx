'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CART_PREVIEW_EVENT, type CartPreviewItem } from '@/lib/cart-preview';
import { fetchCart } from '@/lib/cart';
import { formatPrice } from '@/lib/format';
import { unitPrice } from '@/lib/pricing';
import { useLocale } from '@/components/LocaleProvider';
import PhotoImage from '@/components/PhotoImage';
import PriceText from '@/components/PriceText';
import { ButtonLink } from '@/components/ui/Button';
import { ArrowIcon, CheckIcon, CloseIcon, PartsIcon } from '@/components/ui/Icons';

type Summary = { inCart: number; units: number; subtotal: number };

/**
 * The large "added to cart" overlay. One instance lives in the layout; every add-to-cart button opens it through
 * showCartPreview(). A second add while it is open updates the same overlay instead of stacking another one. The
 * subtotal comes from the cart the API returns, so the numbers here are the cart's, not a copy kept in the browser.
 */
export default function CartPreviewHost() {
  const { t, locale } = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [item, setItem] = useState<CartPreviewItem | null>(null);
  const [summary, setSummary] = useState<Summary | 'loading' | 'failed'>('loading');
  const seq = useRef(0);

  useEffect(() => {
    const onShow = (e: Event) => {
      const next = (e as CustomEvent<CartPreviewItem>).detail;
      const mine = ++seq.current;
      setItem(next);
      setSummary('loading');
      fetchCart()
        .then((cart) => {
          if (mine !== seq.current) return; // a newer add replaced this one
          const items = cart?.items ?? [];
          setSummary({
            inCart: items.find((i) => i.product.id === next.productId)?.quantity ?? next.added,
            units: items.reduce((s, i) => s + i.quantity, 0),
            subtotal: items.reduce((s, i) => s + unitPrice(i.product) * i.quantity, 0),
          });
        })
        .catch(() => mine === seq.current && setSummary('failed'));
    };
    window.addEventListener(CART_PREVIEW_EVENT, onShow);
    return () => window.removeEventListener(CART_PREVIEW_EVENT, onShow);
  }, []);

  useEffect(() => {
    const d = dialogRef.current;
    if (item && d && !d.open) d.showModal();
  }, [item]);

  const close = () => dialogRef.current?.close();
  const ready = typeof summary === 'object';

  return (
    <dialog
      ref={dialogRef}
      onClose={() => setItem(null)}
      onClick={(e) => {
        if (e.target === dialogRef.current) close();
      }}
      aria-labelledby="cp-title"
      className="m-auto w-[calc(100%-1.5rem)] max-w-lg overflow-hidden rounded-3xl bg-background p-0 text-foreground shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)] backdrop:bg-brand-ink/70 backdrop:backdrop-blur-sm"
    >
      {item ? (
        <div className="relative p-6 md:p-8">
          <button
            type="button"
            onClick={close}
            aria-label={t('prClose')}
            className="absolute end-3 top-3 grid h-10 w-10 place-items-center rounded-full text-brand-ink transition hover:bg-brand-ink/10 focus-visible:outline-2 focus-visible:outline-brand-ink"
          >
            <CloseIcon width={18} height={18} />
          </button>

          <p id="cp-title" role="status" className="flex items-center gap-2 pe-10 text-lg font-extrabold text-brand-ink">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-lime text-brand-ink"><CheckIcon width={18} height={18} /></span>
            {t('cpTitle')}
          </p>

          <div className="mt-5 flex items-center gap-4 rounded-2xl border border-border bg-card p-3">
            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-100">
              {item.image ? (
                <PhotoImage url={item.image} alt={item.name} sizes="96px" className="object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center text-slate-400"><PartsIcon width={32} height={32} strokeWidth={1.3} /></div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="line-clamp-2 text-base font-bold leading-snug text-brand-ink">{item.name}</h2>
              <p className="mt-1 text-sm text-muted">
                {t('cpQty')}: <span className="font-bold text-brand-ink">{ready ? summary.inCart : item.added}</span>
              </p>
              <p className="mt-1 text-lg text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>
                <PriceText value={formatPrice(item.unitPrice, locale)} />
              </p>
            </div>
          </div>

          <div className="mt-5 flex items-end justify-between gap-3 border-t border-border pt-4" aria-live="polite">
            <span className="text-sm font-bold text-brand-ink">
              {t('cartSubtotal')}
              {ready ? <span className="block text-xs font-normal text-muted">{summary.units === 1 ? t('cartCountOne') : t('cartCount').replace('{n}', String(summary.units))}</span> : null}
            </span>
            {ready ? (
              <span className="text-end">
                <span className="block text-2xl text-brand-ink" dir="ltr"><PriceText value={formatPrice(summary.subtotal, locale)} /></span>
                <span className="block text-xs font-semibold text-muted">{t('cartPlusShipping')}</span>
              </span>
            ) : (
              <span className="text-sm text-muted">{summary === 'failed' ? t('cpSubtotalFailed') : '…'}</span>
            )}
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={close}
              className="inline-flex items-center justify-center rounded-lg border-2 border-brand-ink px-5 py-3 text-base font-semibold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              {t('cartContinue')}
            </button>
            <ButtonLink href="/checkout" size="lg" className="py-3" onClick={close}>
              {t('checkout')}
              <ArrowIcon width={16} height={16} />
            </ButtonLink>
          </div>
          <p className="mt-3 text-center text-sm">
            <Link href="/cart" onClick={close} className="font-semibold text-brand-ink underline underline-offset-4">{t('partsViewCart')}</Link>
          </p>
        </div>
      ) : null}
    </dialog>
  );
}
