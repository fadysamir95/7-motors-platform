'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiPatch } from '@/lib/api';
import { formatDateTime, formatPrice } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import { Column, DataTable, FilterBar, ListState, PageHeader, Pager, StatusBadge, StatusSelect, filterControl } from '@/components/admin/kit';
import OrderDetailsDialog from '@/components/admin/OrderDetailsDialog';
import { CloseIcon } from '@/components/ui/Icons';

type Order = {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: 'CASH' | 'CARD';
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  total: string | number;
  createdAt: string;
  guestName?: string | null;
  guestPhone?: string | null;
  customer?: { fullName?: string | null; phone?: string | null } | null;
  items: { id: string; quantity: number; product?: { sku: string; translations?: { locale: string; name: string }[] } | null }[];
};

/**
 * Where an order can go from each status. This only trims the choices on screen so a mis-click cannot repeat or
 * undo a step; the API does not enforce these transitions yet.
 */
const NEXT: Record<string, string[]> = {
  PENDING_PAYMENT: ['PAID', 'CANCELLED'],
  PAID: ['PROCESSING', 'REFUNDED'],
  PROCESSING: ['READY_FOR_PICKUP', 'SHIPPED'],
  READY_FOR_PICKUP: ['DELIVERED'],
  SHIPPED: ['DELIVERED'],
};

function OrdersContent() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [payment, setPayment] = useState(params.get('paymentStatus') ?? '');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useAdminList<Order>('/orders', { page, limit: 20, status, paymentStatus: payment });

  const move = async (o: Order, next: string) => {
    if (busy) return;
    const previous = o.status;
    setBusy(o.id);
    list.update(o.id, { status: next });
    try {
      await apiPatch(`/orders/${o.id}/status`, { status: next });
      showToast({ message: t('admStatusChanged') });
      list.reload(); // payment status can change with the order status
    } catch {
      list.update(o.id, { status: previous });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const itemName = (o: Order) => {
    const first = o.items[0]?.product;
    const label = first?.translations?.find((x) => x.locale === locale)?.name ?? first?.translations?.[0]?.name ?? first?.sku ?? '—';
    return o.items.length > 1 ? `${label} · ${t('admMoreItems').replace('{n}', String(o.items.length - 1))}` : label;
  };

  const columns: Column<Order>[] = [
    {
      key: 'order', header: t('admOrderNo'), primary: true,
      cell: (o) => (
        <button type="button" onClick={() => setOpenId(o.id)} className="text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
          <span className="block font-mono text-sm font-extrabold text-brand-ink underline-offset-4 hover:underline" dir="ltr">{o.orderNumber}</span>
          <span className="block text-xs text-muted">{formatDateTime(o.createdAt, locale)}</span>
        </button>
      ),
    },
    { key: 'customer', header: t('admCustomer'), cell: (o) => (<span className="block"><span className="block font-semibold text-brand-ink">{o.customer?.fullName || o.guestName || t('admGuest')}</span><span className="block text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{o.customer?.phone || o.guestPhone || ''}</span></span>) },
    { key: 'items', header: t('admItems'), cell: (o) => <span className="line-clamp-2">{itemName(o)}</span> },
    { key: 'total', header: t('admTotal'), cell: (o) => <span className="font-extrabold text-brand-ink" dir="ltr">{formatPrice(o.total, locale)}</span> },
    { key: 'methods', header: t('admMethods'), cell: (o) => <span className="text-xs">{o.fulfillmentMethod === 'PICKUP' ? t('branchPickup') : t('homeDelivery')} · {o.paymentMethod === 'CASH' ? t('cash') : t('card')}</span> },
    { key: 'payment', header: t('admFilterPayment'), cell: (o) => <StatusBadge kind="payment" status={o.paymentStatus} /> },
    { key: 'status', header: t('admFilterStatus'), actions: true, cell: (o) => <StatusSelect kind="order" value={o.status} options={NEXT[o.status] ?? []} disabled={busy === o.id} label={`${t('admFilterStatus')}: ${o.orderNumber}`} onChange={(next) => void move(o, next)} /> },
  ];

  const filtered = Boolean(status || payment);

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t('admOrdersTitle')} subtitle={t('admOrdersSub')} />
      <FilterBar>
        <select suppressHydrationWarning aria-label={t('admFilterStatus')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={filterControl}>
          <option value="">{t('admFilterAllStatuses')}</option>
          {Object.keys(STATUS.order).map((s) => <option key={s} value={s}>{t(STATUS.order[s].label)}</option>)}
        </select>
        <select suppressHydrationWarning aria-label={t('admFilterPayment')} value={payment} onChange={(e) => { setPayment(e.target.value); setPage(1); }} className={filterControl}>
          <option value="">{t('admFilterAllPayments')}</option>
          {Object.keys(STATUS.payment).map((s) => <option key={s} value={s}>{t(STATUS.payment[s].label)}</option>)}
        </select>
        {filtered ? (
          <button type="button" onClick={() => { setStatus(''); setPayment(''); setPage(1); }} className="inline-flex items-center gap-1 text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">
            <CloseIcon width={14} height={14} />{t('admClearFilters')}
          </button>
        ) : null}
      </FilterBar>
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(list.total))}</p> : null}
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <DataTable rows={list.items} columns={columns} />
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>
      {openId ? <OrderDetailsDialog orderId={openId} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={null}>
      <OrdersContent />
    </Suspense>
  );
}
