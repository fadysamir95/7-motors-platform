'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { partName } from '@/lib/part-name';
import { useLocale } from '@/components/LocaleProvider';
import { ButtonLink } from '@/components/ui/Button';
import PriceText from '@/components/PriceText';
import { ArrowIcon, CheckIcon, WrenchIcon } from '@/components/ui/Icons';

type Summary = {
  id: string;
  orderNumber?: string;
  total?: string | number;
  shippingFee?: string | number;
  shippingPending?: boolean;
  paymentMethod?: 'CASH' | 'CARD';
  paymentStatus?: string;
  fulfillmentMethod?: 'PICKUP' | 'DELIVERY';
  token?: string;
  items?: { sku: string; quantity: number; translations?: { locale: string; name: string }[] }[];
};

function readSummary(id: string): Summary | null {
  try {
    const raw = sessionStorage.getItem('lastOrder');
    const parsed = raw ? (JSON.parse(raw) as Summary) : null;
    return parsed && parsed.id === id ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Order confirmation. The details come from the confirmation endpoint: the signed-in owner is recognised by their
 * account, a guest by the token in the link (#t=...) or the one checkout kept for this visit. While that loads, or if
 * it cannot be reached, the summary stored by checkout is shown, and failing that just the order reference.
 */
export default function OrderSuccessPage() {
  const params = useParams();
  const id = params?.id as string;
  const { t, locale } = useLocale();
  const [order, setOrder] = useState<Summary | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    const stored = readSummary(id);
    const token = new URLSearchParams(window.location.hash.slice(1)).get('t') ?? stored?.token;
    Promise.resolve().then(() => alive && setOrder(stored ?? (token ? { id, token } : null)));
    api<Summary>(`/orders/${id}/confirmation`, { headers: token ? { 'x-order-token': token } : {} })
      .then((full) => alive && setOrder((current) => ({ ...current, ...full })))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id]);

  if (order === undefined) return <div className="min-h-[50vh]" aria-busy="true" />;

  const reference = order?.orderNumber ?? String(id).slice(0, 8).toUpperCase();
  const pickup = order?.fulfillmentMethod === 'PICKUP';
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: t('orderNumber'), value: <span className="font-mono font-bold" dir="ltr">{reference}</span> },
    ...(order?.total !== undefined ? [{ label: order.shippingPending ? t('okGoodsTotal') : t('total'), value: <span className="text-xl" dir="ltr"><PriceText value={formatPrice(order.total, locale)} /></span> }] : []),
    ...(order?.shippingPending ? [{ label: t('okShipPending'), value: <span className="text-sm">{t('okShipPendingValue')}</span> }] : Number(order?.shippingFee) > 0 ? [{ label: t('okShipping'), value: <span dir="ltr">{formatPrice(order!.shippingFee!, locale)}</span> }] : []),
    ...(order?.paymentMethod ? [{ label: t('okPayment'), value: `${order.paymentMethod === 'CASH' ? t('cash') : t('card')} · ${order.paymentStatus === 'PAID' ? t('okPaid') : t('okPending')}` }] : []),
    ...(order?.fulfillmentMethod ? [{ label: t('okFulfillment'), value: pickup ? t('branchPickup') : t('homeDelivery') }] : []),
  ];

  return (
    <div>
      <section className="bg-brand-ink text-brand-bone">
        <div className="container-xl py-8 md:py-10">
          <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold" aria-label={`${t('coStepCart')} → ${t('coStepDetails')} → ${t('coStepDone')}`}>
            {[t('coStepCart'), t('coStepDetails')].map((label) => (
              <li key={label} className="inline-flex items-center gap-3 text-brand-bone/70">
                <span className="inline-flex items-center gap-2">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-bone/15"><CheckIcon width={14} height={14} strokeWidth={3} /></span>
                  {label}
                </span>
                <span aria-hidden="true" className="h-px w-6 bg-brand-bone/30" />
              </li>
            ))}
            <li className="inline-flex items-center gap-2 text-brand-lime" aria-current="step">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-lime text-brand-ink"><CheckIcon width={14} height={14} strokeWidth={3} /></span>
              {t('coStepDone')}
            </li>
          </ol>
        </div>
      </section>

      <div className="container-xl py-10 md:py-14">
        <div className="mx-auto max-w-xl text-center">
          <div className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-brand-lime text-brand-ink shadow-[0_0_0_10px_rgb(198_245_63/0.25)]">
            <CheckIcon width={38} height={38} strokeWidth={2.5} />
          </div>
          <h1 className="font-display mt-6 text-3xl font-extrabold text-brand-ink md:text-4xl">{t('okTitle')}</h1>
          <p className="mt-2 text-muted">{t('okDesc')}</p>

          <dl className="mt-8 divide-y divide-border rounded-2xl border border-border bg-card text-start shadow-sm">
            {rows.map((r) => (
              <div key={r.label} className="flex items-center justify-between gap-4 px-5 py-3.5">
                <dt className="text-sm text-muted">{r.label}</dt>
                <dd className="text-end font-semibold text-brand-ink">{r.value}</dd>
              </div>
            ))}
          </dl>
          {order?.items?.length ? (
            <div className="mt-4 rounded-2xl border border-border bg-card px-5 py-4 text-start shadow-sm">
              <h2 className="text-sm font-bold text-brand-ink">{t('okItems')}</h2>
              <ul className="mt-2 divide-y divide-border">
                {order.items.map((i) => {
                  return (
                    <li key={i.sku} className="flex items-center justify-between gap-4 py-2 text-sm">
                      <span className="min-w-0 truncate font-semibold text-brand-ink">{partName(i.translations, i.sku)}</span>
                      <span className="shrink-0 font-bold text-muted" dir="ltr">× {i.quantity}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {order?.fulfillmentMethod ? (
            <div className="mt-4 rounded-2xl border border-border bg-card px-5 py-4 text-start shadow-sm">
              <h2 className="text-sm font-bold text-brand-ink">{t('okNextTitle')}</h2>
              <p className="mt-1 text-sm text-brand-ink/80">{pickup ? t('okNextPickup') : t('okNextDelivery')}</p>
            </div>
          ) : null}
          <p className="mt-3 text-sm text-muted">{t('okKeep')}</p>
          <p className="mt-1 text-sm">
            <Link href={`/track?n=${encodeURIComponent(reference)}`} className="font-bold text-brand-ink underline underline-offset-4">{t('trkLink')}</Link>
          </p>

          <div className="mt-8 rounded-2xl bg-brand-ink p-6 text-start text-brand-bone">
            <div className="flex items-start gap-4">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-lime text-brand-ink"><WrenchIcon width={22} height={22} /></span>
              <div>
                <h2 className="text-lg font-extrabold">{t('okInstallTitle')}</h2>
                <p className="mt-1 text-sm text-brand-bone/75">{t('okInstallDesc')}</p>
              </div>
            </div>
            <ButtonLink href={`/booking?orderId=${id}${order?.token ? `#t=${order.token}` : ''}`} size="lg" className="mt-5 w-full">
              {t('okBookCta')}
              <ArrowIcon width={16} height={16} />
            </ButtonLink>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-6 text-sm font-semibold text-brand-ink">
            <Link href="/vehicles" className="underline underline-offset-4">{t('cartContinue')}</Link>
            <Link href="/" className="underline underline-offset-4">{t('home')}</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
