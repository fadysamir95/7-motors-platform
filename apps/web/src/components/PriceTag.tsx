'use client';
import { formatPrice } from '@/lib/format';
import { discountPercent, unitPrice, type Priced } from '@/lib/pricing';
import { useLocale } from '@/components/LocaleProvider';
import PriceText from '@/components/PriceText';

/** The price a customer pays; on a sale it also shows the old price struck through and the percentage off. */
export default function PriceTag({ product }: { product: Priced }) {
  const { t, locale } = useLocale();
  const off = discountPercent(product);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <PriceText value={formatPrice(unitPrice(product), locale)} />
      {off ? (
        <>
          <s className="text-sm font-semibold text-muted" aria-label={t('ptWas')}>{formatPrice(product.price, locale)}</s>
          <span className="rounded-md bg-red-600 px-1.5 py-0.5 text-xs font-extrabold text-white">{t('ptOff').replace('{n}', String(off))}</span>
        </>
      ) : null}
    </span>
  );
}
