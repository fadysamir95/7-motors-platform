'use client';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiGet } from '@/lib/api';
import { formatDateTime, formatPrice } from '@/lib/format';
import { partName } from '@/lib/part-name';
import { siteConfig } from '@/lib/site-config';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';

type Order = {
  id: string;
  orderNumber: string;
  paymentStatus: string;
  paymentMethod: 'CASH' | 'CARD';
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  subtotal: string | number;
  shippingFee: string | number;
  total: string | number;
  guestName?: string | null;
  guestPhone?: string | null;
  deliveryAddress?: string | null;
  notes?: string | null;
  createdAt: string;
  customer?: { fullName?: string | null; phone?: string | null } | null;
  items: {
    id: string;
    quantity: number;
    unitPrice: string | number;
    subtotal: string | number;
    product?: { sku: string; partCode?: string | null; translations?: { locale: string; name: string }[] } | null;
  }[];
};

/**
 * A sheet for the person who prepares or delivers an order: what to pick (with a box to tick each part), where it goes
 * and how much to collect. It is only for staff and is meant to be printed (Ctrl+P): the site header, footer and the
 * staff menu are hidden by the print rules in globals.css. It shows what the customer wrote, never the staff's own notes.
 */
export default function OrderPrintPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useLocale();
  const [order, setOrder] = useState<Order | null>(null);
  const [problem, setProblem] = useState<'none' | 'denied' | 'missing' | 'failed'>('none');

  useEffect(() => {
    let alive = true;
    apiGet(`/orders/${id}`)
      .then((o) => alive && setOrder(o))
      .catch((e) => {
        if (!alive) return;
        const text = e instanceof Error ? e.message : '';
        setProblem(/"statusCode":403/.test(text) ? 'denied' : /"statusCode":404/.test(text) ? 'missing' : 'failed');
      });
    return () => {
      alive = false;
    };
  }, [id]);

  const money = (v: string | number) => formatPrice(v, locale);
  const contact = [siteConfig.phone, siteConfig.email, siteConfig.address].filter(Boolean).join(' · ');

  if (problem !== 'none') {
    return (
      <div className="container-xl py-10">
        <p role="alert" className="font-semibold text-red-800">{problem === 'denied' ? t('opNoAccess') : problem === 'missing' ? t('opNotFound') : t('admLoadError')}</p>
        <Link href="/admin/orders" className="mt-4 inline-block font-bold text-brand-ink underline underline-offset-4">{t('opBack')}</Link>
      </div>
    );
  }
  if (!order) return <div className="grid min-h-[50vh] place-items-center"><CarLoader label={t('loadingLabel')} /></div>;

  const customer = order.customer?.fullName || order.guestName || t('admGuest');
  const phone = order.customer?.phone || order.guestPhone;
  const delivery = Number(order.shippingFee);
  const units = order.items.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="container-xl py-6 print:p-0">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/admin/orders" className="text-sm font-bold text-brand-ink underline underline-offset-4">{t('opBack')}</Link>
        <button type="button" onClick={() => window.print()} className="inline-flex h-11 items-center rounded-lg bg-brand-lime px-6 font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
          {t('opPrint')}
        </button>
      </div>

      <article className="mx-auto max-w-[210mm] rounded-2xl border border-border bg-white p-6 text-brand-ink shadow-sm print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
        {/* A div, not a <header>: the print rules hide every <header> (the site's), including this one. */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-brand-ink pb-4">
          <div>
            <div className="print-exact inline-block rounded-lg bg-brand-ink px-3 py-2">
              <Image src="/brand/logo-dark-bg.png" alt="SEVEN MOTORS" width={3122} height={676} sizes="160px" className="h-7 w-auto" />
            </div>
            {contact ? <p className="mt-2 text-xs text-muted">{contact}</p> : null}
          </div>
          <div className="text-end">
            <p className="text-sm font-bold text-muted">{t('opSheet')}</p>
            <p className="font-mono text-2xl font-extrabold" dir="ltr">{order.orderNumber}</p>
            <p className="text-sm text-muted">{formatDateTime(order.createdAt, locale)}</p>
          </div>
        </div>

        <section className="mt-4 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-bold text-muted">{t('admCustomer')}</p>
            <p className="text-base font-extrabold">{customer}</p>
            {phone ? <p className="font-bold"><bdi dir="ltr">{phone}</bdi></p> : null}
          </div>
          <div>
            <p className="text-xs font-bold text-muted">{t('okFulfillment')}</p>
            <p className="text-base font-extrabold">{order.fulfillmentMethod === 'PICKUP' ? t('branchPickup') : t('homeDelivery')}</p>
            <p className="font-semibold">{`${order.paymentMethod === 'CASH' ? t('cash') : t('card')} · ${order.paymentStatus === 'PAID' ? t('okPaid') : t('okPending')}`}</p>
          </div>
          {order.deliveryAddress ? (
            <div className="sm:col-span-2">
              <p className="text-xs font-bold text-muted">{t('admAddress')}</p>
              <p className="text-base font-bold">{order.deliveryAddress}</p>
            </div>
          ) : null}
          {order.notes ? (
            <div className="sm:col-span-2">
              <p className="text-xs font-bold text-muted">{t('admNotes')}</p>
              <p className="font-semibold">{order.notes}</p>
            </div>
          ) : null}
        </section>

        <table className="mt-5 w-full border-collapse text-sm">
          <thead>
            <tr className="bg-slate-100 text-xs font-bold text-muted print-exact">
              <th scope="col" className="w-10 border border-slate-300 px-2 py-2 text-center">{t('opPicked')}</th>
              <th scope="col" className="border border-slate-300 px-2 py-2 text-start">{t('opItem')}</th>
              <th scope="col" className="w-16 border border-slate-300 px-2 py-2 text-center">{t('admQty')}</th>
              <th scope="col" className="w-28 border border-slate-300 px-2 py-2 text-end">{t('opUnit')}</th>
              <th scope="col" className="w-28 border border-slate-300 px-2 py-2 text-end">{t('total')}</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => (
              <tr key={i.id} className="break-inside-avoid align-top">
                <td className="border border-slate-300 px-2 py-2 text-center"><span className="inline-block h-5 w-5 rounded border-2 border-brand-ink align-middle" aria-hidden="true" /></td>
                <td className="border border-slate-300 px-2 py-2">
                  <p className="font-extrabold">{partName(i.product?.translations, i.product?.sku ?? '')}</p>
                  <p className="text-xs text-muted">
                    <bdi dir="ltr">{[i.product?.sku, i.product?.partCode].filter(Boolean).join(' · ')}</bdi>
                  </p>
                </td>
                <td className="border border-slate-300 px-2 py-2 text-center text-base font-extrabold">{i.quantity}</td>
                <td className="border border-slate-300 px-2 py-2 text-end" dir="ltr">{money(i.unitPrice)}</td>
                <td className="border border-slate-300 px-2 py-2 text-end font-bold" dir="ltr">{money(i.subtotal)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2} className="px-2 pt-3 text-xs font-bold text-muted">{t('opUnitsCount').replace('{n}', String(units))}</td>
              <td colSpan={2} className="px-2 pt-3 text-end text-sm text-muted">{t('opSubtotal')}</td>
              <td className="px-2 pt-3 text-end font-semibold" dir="ltr">{money(order.subtotal)}</td>
            </tr>
            {delivery > 0 ? (
              <tr>
                <td colSpan={4} className="px-2 text-end text-sm text-muted">{t('opDelivery')}</td>
                <td className="px-2 text-end font-semibold" dir="ltr">{money(order.shippingFee)}</td>
              </tr>
            ) : null}
            <tr>
              <td colSpan={4} className="px-2 pt-1 text-end text-base font-extrabold">{t('total')}</td>
              <td className="px-2 pt-1 text-end text-xl font-extrabold" dir="ltr">{money(order.total)}</td>
            </tr>
          </tfoot>
        </table>

        <section className="mt-10 grid gap-8 text-sm sm:grid-cols-2 break-inside-avoid">
          <div><div className="h-10 border-b border-brand-ink" /><p className="mt-1 text-xs font-bold text-muted">{t('opPreparedBy')}</p></div>
          <div><div className="h-10 border-b border-brand-ink" /><p className="mt-1 text-xs font-bold text-muted">{t('opReceivedBy')}</p></div>
        </section>
      </article>
    </div>
  );
}
