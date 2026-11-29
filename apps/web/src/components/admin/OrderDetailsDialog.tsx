'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { formatDateTime, formatPrice } from '@/lib/format';
import { partName } from '@/lib/part-name';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';
import { StatusBadge } from '@/components/admin/kit';

type Order = {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: 'CASH' | 'CARD';
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  subtotal: string | number;
  shippingFee: string | number;
  tax: string | number;
  total: string | number;
  guestName?: string | null;
  guestPhone?: string | null;
  deliveryAddress?: string | null;
  notes?: string | null;
  createdAt: string;
  customer?: { fullName?: string | null; phone?: string | null } | null;
  items: { id: string; quantity: number; unitPrice: string | number; subtotal: string | number; product?: { sku: string; translations?: { locale: string; name: string }[] } | null }[];
  statusHistory?: { id: string; status: string; note?: string | null; createdAt: string }[];
};

/** Everything about one order: who, what, how much, and how its status moved. */
export default function OrderDetailsDialog({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { t, locale } = useLocale();
  const [order, setOrder] = useState<Order | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet(`/orders/${orderId}`)
      .then((o) => alive && setOrder(o))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [orderId]);

  const money = (v: string | number) => formatPrice(v, locale);
  const itemName = (i: Order['items'][number]) => partName(i.product?.translations, i.product?.sku ?? '');
  const name = order ? order.customer?.fullName || order.guestName || t('admGuest') : '';
  const phone = order ? order.customer?.phone || order.guestPhone : '';

  return (
    <Modal title={order ? `${t('admOrderNo')} ${order.orderNumber}` : t('admOrderDetails')} onClose={onClose} size="lg">
      {failed ? (
        <p role="alert" className="px-6 py-10 text-center font-semibold text-red-800">{t('admLoadError')}</p>
      ) : !order ? (
        <div className="grid place-items-center py-16"><CarLoader label={t('loadingLabel')} /></div>
      ) : (
        <div className="space-y-5 px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge kind="order" status={order.status} />
            <StatusBadge kind="payment" status={order.paymentStatus} />
            <span className="text-sm text-muted">{formatDateTime(order.createdAt, locale)}</span>
            <a href={`/admin/orders/${order.id}/print`} target="_blank" rel="noopener" className="ms-auto inline-flex h-9 items-center rounded-lg border border-border px-3 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">
              {t('opPrint')}
            </a>
          </div>

          <dl className="grid gap-3 rounded-2xl bg-slate-100 p-4 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">{t('admCustomer')}</dt><dd className="font-bold text-brand-ink">{name}</dd></div>
            <div><dt className="text-muted">{t('admPhone')}</dt><dd className="font-bold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{phone || '—'}</dd></div>
            <div><dt className="text-muted">{t('admMethods')}</dt><dd className="font-bold text-brand-ink">{order.fulfillmentMethod === 'PICKUP' ? t('branchPickup') : t('homeDelivery')} · {order.paymentMethod === 'CASH' ? t('cash') : t('card')}</dd></div>
            {order.deliveryAddress ? <div><dt className="text-muted">{t('admAddress')}</dt><dd className="font-bold text-brand-ink">{order.deliveryAddress}</dd></div> : null}
            {order.notes ? <div className="sm:col-span-2"><dt className="text-muted">{t('admNotes')}</dt><dd className="font-semibold text-brand-ink">{order.notes}</dd></div> : null}
          </dl>

          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-slate-100 text-xs font-bold text-muted">
                <tr>
                  <th className="px-4 py-2.5 text-start">{t('admItems')}</th>
                  <th className="px-4 py-2.5 text-start">{t('admQty')}</th>
                  <th className="px-4 py-2.5 text-start">{t('admTotal')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {order.items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-4 py-2.5 font-semibold text-brand-ink">{itemName(i)}</td>
                    <td className="px-4 py-2.5" dir="ltr" style={{ textAlign: 'start' }}>{i.quantity}</td>
                    <td className="px-4 py-2.5 font-bold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{money(i.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50">
                  <td colSpan={2} className="px-4 py-3 font-extrabold text-brand-ink">{t('admTotal')}</td>
                  <td className="px-4 py-3 text-base font-extrabold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{money(order.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {order.statusHistory?.length ? (
            <div>
              <h3 className="text-sm font-extrabold text-brand-ink">{t('admHistory')}</h3>
              <ol className="mt-3 space-y-3 border-s-2 border-border ps-4">
                {[...order.statusHistory].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute -start-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-brand-ink" aria-hidden="true" />
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge kind="order" status={h.status} />
                      <span className="text-xs text-muted">{formatDateTime(h.createdAt, locale)}</span>
                    </div>
                    {h.note ? <p className="mt-1 text-sm text-muted">{h.note}</p> : null}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
