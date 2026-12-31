'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPatch } from '@/lib/api';
import { showToast } from '@/lib/toast';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';
import { Qty } from '@/components/admin/kit';
import { Button } from '@/components/ui/Button';
import { formatDateTime, formatPrice } from '@/lib/format';
import { partName } from '@/lib/part-name';
import { fillOrderTemplate, messageKinds, orderMessage, whatsappNumber, type MessageKind } from '@/lib/order-messages';
import { useConfirmationTemplate } from '@/lib/use-confirmation-template';
import ConfirmationTemplateDialog from '@/components/admin/ConfirmationTemplateDialog';
import { trackUrl } from '@/lib/site-url';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';
import { StatusBadge } from '@/components/admin/kit';
import WhatsAppConfirmedBadge from '@/components/admin/WhatsAppConfirmedBadge';
import { apiPost } from '@/lib/api';

type Order = {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: 'CASH' | 'CARD';
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  subtotal: string | number;
  shippingFee: string | number;
  shippingPending?: boolean;
  whatsappConfirmedAt?: string | null;
  whatsappConfirmedBy?: string | null;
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
  const roles = useAdminRoles();
  const [fee, setFee] = useState('');
  const [savingFee, setSavingFee] = useState(false);
  const [feeError, setFeeError] = useState(false);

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
  const canSetShipping = Boolean(order && order.fulfillmentMethod === 'DELIVERY' && (order.status === 'CONFIRMED' || order.status === 'PENDING_PAYMENT') && order.paymentStatus !== 'PAID' && canUse(roles, ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER']));
  const saveFee = async () => {
    if (!order || savingFee || !/^\d{1,6}(\.\d{1,2})?$/.test(fee.trim())) {
      setFeeError(true);
      return;
    }
    setSavingFee(true);
    setFeeError(false);
    try {
      setOrder(await apiPatch(`/orders/${order.id}/shipping`, { shippingFee: fee.trim() }));
      setFee('');
      showToast({ message: t('admShipSaved') });
    } catch {
      setFeeError(true);
    } finally {
      setSavingFee(false);
    }
  };
  const itemName = (i: Order['items'][number]) => partName(i.product?.translations, i.product?.sku ?? '');
  const name = order ? order.customer?.fullName || order.guestName || t('admGuest') : '';
  const phone = order ? order.customer?.phone || order.guestPhone : '';
  const waNumber = whatsappNumber(phone);
  const kinds = order && canUse(roles, ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER']) ? messageKinds(order) : [];
  const saved = useConfirmationTemplate('order').value;
  const [editingText, setEditingText] = useState(false);
  const waHref = (kind: MessageKind) =>
    order
      ? whatsappLink(
          kind === 'confirmed' && saved
            ? fillOrderTemplate(saved.template, { ...order, items: order.items.map((i) => ({ quantity: i.quantity, name: partName(i.product?.translations, i.product?.sku ?? '') })) }, { customerName: order.customer?.fullName || order.guestName || undefined, trackUrl: trackUrl(order.orderNumber), money: (v) => formatPrice(v, 'ar') })
            : orderMessage(kind, { ...order, items: order.items.map((i) => ({ quantity: i.quantity, name: partName(i.product?.translations, i.product?.sku ?? '') })) }, { customerName: order.customer?.fullName || order.guestName || undefined, trackUrl: trackUrl(order.orderNumber), money: (v) => formatPrice(v, 'ar') }),
          waNumber,
        )
      : '#';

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
            <WhatsAppConfirmedBadge at={order.whatsappConfirmedAt} by={order.whatsappConfirmedBy} />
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
                  <th className="w-20 px-4 py-2.5 text-center">{t('admQty')}</th>
                  <th className="px-4 py-2.5 text-start">{t('admTotal')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {order.items.map((i) => (
                  <tr key={i.id}>
                    <td className="px-4 py-2.5 font-semibold text-brand-ink">{itemName(i)}</td>
                    <td className="px-4 py-2.5 text-center"><Qty value={i.quantity} /></td>
                    <td className="px-4 py-2.5 font-bold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{money(i.subtotal)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className="px-4 py-2 text-muted">{t('admSubtotal')}</td>
                  <td className="px-4 py-2 font-semibold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{money(order.subtotal)}</td>
                </tr>
                {order.fulfillmentMethod === 'DELIVERY' ? (
                  <tr>
                    <td colSpan={2} className="px-4 py-2 text-muted">{t('admShipRow')}</td>
                    <td className="px-4 py-2 font-semibold text-brand-ink" style={{ textAlign: 'start' }}>
                      {order.shippingPending ? <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">{t('admShipPending')}</span> : <span dir="ltr">{money(order.shippingFee)}</span>}
                    </td>
                  </tr>
                ) : null}
                <tr className="bg-slate-50">
                  <td colSpan={2} className="px-4 py-3 font-extrabold text-brand-ink">{t('admTotal')}</td>
                  <td className="px-4 py-3 text-base font-extrabold text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{money(order.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {canSetShipping ? (
            <div className="rounded-2xl border border-border bg-slate-50 p-4">
              <label htmlFor="od-ship" className="text-sm font-bold text-brand-ink">{t('admShipSet')}</label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input suppressHydrationWarning id="od-ship" inputMode="decimal" dir="ltr" value={fee} onChange={(e) => { setFee(e.target.value); setFeeError(false); }} aria-invalid={feeError} className="h-11 w-36 rounded-xl border border-border bg-card px-3 text-start text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40" />
                <Button onClick={() => void saveFee()} disabled={savingFee}>{t('admShipSave')}</Button>
              </div>
              <p className="mt-2 text-xs text-muted">{t('admShipHint')}</p>
              {feeError ? <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{t('admShipFail')}</p> : null}
            </div>
          ) : null}

          {kinds.length > 0 ? (
            <div className="rounded-2xl border border-border bg-slate-50 p-4">
              <h3 className="text-sm font-extrabold text-brand-ink">{t('wmTitle')}</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {kinds.map((k) =>
                  waNumber ? (
                    <a key={k} href={waHref(k)} target="_blank" rel="noopener noreferrer" onClick={k === 'confirmed' ? () => { apiPost(`/orders/${order.id}/whatsapp-confirmed`).then(() => apiGet(`/orders/${order.id}`).then(setOrder)).catch(() => showToast({ message: t('wacMarkFailed'), tone: 'error' })); } : undefined} className="inline-flex h-10 items-center rounded-lg border border-border bg-card px-3 text-sm font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">
                      {t(`wm_${k}` as Parameters<typeof t>[0])}
                    </a>
                  ) : (
                    <span key={k} aria-disabled="true" className="inline-flex h-10 cursor-not-allowed items-center rounded-lg border border-border bg-card px-3 text-sm font-bold text-muted opacity-60">
                      {t(`wm_${k}` as Parameters<typeof t>[0])}
                    </span>
                  ),
                )}
              </div>
              <p className="mt-2 text-xs text-muted">{waNumber ? t('wmHint') : t('wmNoPhone')}</p>
              <button type="button" onClick={() => setEditingText(true)} className="mt-2 text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('ocEditBtn')}</button>
            </div>
          ) : null}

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
      {editingText ? <ConfirmationTemplateDialog kind="order" onClose={() => setEditingText(false)} /> : null}
    </Modal>
  );
}
