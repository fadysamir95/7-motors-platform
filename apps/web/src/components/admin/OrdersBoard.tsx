'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatDateTime, formatPrice } from '@/lib/format';
import { partName } from '@/lib/part-name';
import { showToast } from '@/lib/toast';
import { OrderAction, useOrderActions } from '@/lib/order-actions';
import { useFocusedList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import type { TranslationKey } from '@/lib/i18n';
import { Button } from '@/components/ui/Button';
import { Column, DataTable, FilterBar, ListState, filterControl, PageHeader, Pager, Qty, StatusBadge } from '@/components/admin/kit';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';
import FocusBanner, { FOCUS_CARD, FOCUS_ROW, useFocus } from '@/components/admin/FocusBanner';
import OrderDetailsDialog from '@/components/admin/OrderDetailsDialog';
import ExportButton from '@/components/admin/ExportButton';
import WhatsAppConfirmedBadge from '@/components/admin/WhatsAppConfirmedBadge';
import ConfirmOrderWhatsAppButton from '@/components/admin/ConfirmOrderWhatsAppButton';
import ConfirmationTemplateDialog from '@/components/admin/ConfirmationTemplateDialog';

type Order = {
  id: string;
  orderNumber: string;
  status: string;
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  paymentMethod?: string;
  subtotal: string | number;
  shippingFee: string | number;
  shippingPending?: boolean;
  total: string | number;
  createdAt: string;
  shippedAt?: string | null;
  returnedAt?: string | null;
  cancelledAt?: string | null;
  whatsappConfirmedAt?: string | null;
  whatsappConfirmedBy?: string | null;
  guestName?: string | null;
  guestPhone?: string | null;
  customer?: { fullName?: string | null; phone?: string | null } | null;
  items: { id: string; quantity: number; product?: { sku: string; translations?: { locale: string; name: string }[] } | null }[];
};

/** Which orders a board shows: the ones being handled, the sales (shipped), or the returns. Cancelled ones are a second tab of the first. */
export type BoardMode = 'active' | 'sales' | 'returns' | 'shipping';

const COPY: Record<BoardMode, { title: TranslationKey; sub: TranslationKey }> = {
  active: { title: 'admOrdersTitle', sub: 'admOrdersSub' },
  sales: { title: 'ordSalesTitle', sub: 'ordSalesSub' },
  returns: { title: 'ordReturnsTitle', sub: 'ordReturnsSub' },
  shipping: { title: 'ordShippingTitle', sub: 'ordShippingSub' },
};

const CONFIRM: Record<OrderAction, { title: TranslationKey; ask: TranslationKey; done: TranslationKey; tone: 'primary' | 'danger' }> = {
  SHIPPED: { title: 'ordShipBtn', ask: 'ordShipAsk', done: 'ordShippedToast', tone: 'primary' },
  DELIVERED: { title: 'ordDeliverBtn', ask: 'ordDeliverAsk', done: 'ordDeliveredToast', tone: 'primary' },
  CANCELLED: { title: 'ordCancelBtn', ask: 'ordCancelAsk', done: 'ordCancelledToast', tone: 'danger' },
  RETURNED: { title: 'ordReturnBtn', ask: 'ordReturnAsk', done: 'ordReturnedToast', tone: 'danger' },
};

/**
 * One list for the three order screens (see BoardMode). The row actions ask for confirmation, call the API and only then
 * refresh the list: the order leaves this screen because the server moved it, not because the browser hid it.
 */
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
// Only a real calendar day (2026-13-45 has the right shape but is not one) is taken from the address.
const dayParam = (v: string | null) => {
  if (!v || !DAY.test(v)) return "";
  const d = new Date(v + "T00:00:00Z");
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? "" : v;
};

export default function OrdersBoard({ mode }: { mode: BoardMode }) {
  // useSearchParams needs a Suspense boundary; the three order pages share this one.
  return (
    <Suspense fallback={null}>
      <OrdersBoardContent mode={mode} />
    </Suspense>
  );
}

function OrdersBoardContent({ mode: start }: { mode: BoardMode }) {
  const { t, locale } = useLocale();
  // Cancelling and the message text are for administrators; the API refuses anyone else.
  const isAdmin = canUse(useAdminRoles(), ['SUPER_ADMIN', 'ADMIN']);
  const params = useSearchParams();
  const focus = useFocus();
  // The dashboard links here with ?from=&to= (Cairo days); anything that is not YYYY-MM-DD is ignored.
  const [from, setFrom] = useState(dayParam(params.get("from")));
  const [to, setTo] = useState(dayParam(params.get("to")));
  const badRange = Boolean(from && to && from > to);
  // Sales history and returns are one screen with two tabs; `start` only picks the tab it opens on.
  const [group, setGroup] = useState<BoardMode>(start);
  const mode: BoardMode = start === 'active' || start === 'shipping' ? start : group;
  const [cancelled, setCancelled] = useState(false);
  const [page, setPage] = useState(1);
  const [fulfillment, setFulfillment] = useState<'' | 'PICKUP' | 'DELIVERY'>('');
  const [whatsapp, setWhatsapp] = useState<'' | 'confirmed' | 'pending'>('');
  const [templateOpen, setTemplateOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ order: Order; action: OrderAction } | null>(null);
  const actions = useOrderActions();
  const view = mode === 'active' && cancelled ? 'cancelled' : mode;
  // Opened from a notification: the usual list, with that order marked (and added on top if this list leaves it out).
  const list = useFocusedList<Order>('/orders', { page, limit: 20, view, fulfillment, whatsapp, from: badRange ? '' : from, to: badRange ? '' : to },
    focus ? { params: { id: focus }, match: (o) => o.id === focus } : null, page === 1 && !cancelled && !fulfillment && !whatsapp && !from && !to);

  const confirm = async () => {
    if (!pending) return;
    const { order, action } = pending;
    const result = await actions.run(order.id, action);
    if (result === null) return;
    setPending(null);
    if (result === 'done') showToast({ message: t(CONFIRM[action].done) });
    else showToast({ message: t(result === 'conflict' ? 'ordConflict' : 'ordFailed'), tone: 'error' });
    if (result !== 'failed') list.reload();
  };

  const itemName = (o: Order) => {
    const first = o.items[0]?.product;
    const label = first ? partName(first.translations, first.sku) : '—';
    return o.items.length > 1 ? `${label} · ${t('admMoreItems').replace('{n}', String(o.items.length - 1))}` : label;
  };
  const units = (o: Order) => o.items.reduce((n, i) => n + i.quantity, 0);
  const dateOf = (o: Order) => (view === 'returns' ? o.returnedAt : view === 'sales' || view === 'shipping' ? o.shippedAt ?? o.createdAt : view === 'cancelled' ? o.cancelledAt : null);
  const dateHeader = view === 'returns' ? t('ordReturnedOn') : view === 'sales' || view === 'shipping' ? t('ordShippedOn') : t('ordCancelledOn');

  const columns: Column<Order>[] = [
    {
      key: 'order', header: t('admOrderNo'), primary: true, className: 'whitespace-nowrap',
      cell: (o) => (
        <button type="button" onClick={() => setOpenId(o.id)} className="text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
          <span className="block font-mono text-[13px] font-extrabold text-brand-ink underline-offset-4 hover:underline" dir="ltr">{o.orderNumber}</span>
          <span className="block text-xs text-muted">{formatDateTime(o.createdAt, locale)}</span>
        </button>
      ),
    },
    { key: 'customer', header: t('admCustomer'), className: 'whitespace-nowrap', cell: (o) => (<span className="block"><span className="block max-w-[11rem] truncate font-semibold text-brand-ink">{o.customer?.fullName || o.guestName || t('admGuest')}</span><span className="block text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{o.customer?.phone || o.guestPhone || ''}</span></span>) },
    { key: 'items', header: t('admItems'), className: 'min-w-[11rem]', cell: (o) => <span className="block"><span className="line-clamp-2 font-semibold text-brand-ink">{itemName(o)}</span></span> },
    { key: 'qty', header: t('admQty'), className: 'w-20 !text-center', cell: (o) => <Qty value={units(o)} /> },
    { key: 'total', header: t('admTotal'), className: 'whitespace-nowrap', cell: (o) => <span className="font-extrabold tabular-nums text-brand-ink" dir="ltr">{formatPrice(o.total, locale)}</span> },
    { key: 'fulfillment', header: t('ordFulfillment'), className: 'whitespace-nowrap', cell: (o) => <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${o.fulfillmentMethod === 'PICKUP' ? 'bg-slate-200 text-brand-ink' : 'bg-blue-100 text-blue-900'}`}>{o.fulfillmentMethod === 'PICKUP' ? t('branchPickup') : t('homeDelivery')}</span> },
    ...(mode === 'active' && !cancelled ? [] : [{ key: 'date', header: dateHeader, className: 'whitespace-nowrap', cell: (o: Order) => <span className="text-xs">{dateOf(o) ? formatDateTime(dateOf(o) as string, locale) : '—'}</span> }]),
    { key: 'status', header: t('admFilterStatus'), className: 'whitespace-nowrap', cell: (o) => {
      // An open order is always "confirmed", so its state is whether the customer was told on WhatsApp; later states keep their own badge.
      const open = o.status === 'CONFIRMED' || o.status === 'PENDING_PAYMENT';
      return (
        <span className="flex flex-col items-start gap-1.5">
          {open ? null : <StatusBadge kind="order" status={o.status} />}
          <WhatsAppConfirmedBadge at={o.whatsappConfirmedAt} by={o.whatsappConfirmedBy} showPending={open} />
        </span>
      );
    } },
    {
      key: 'actions', header: t('ordActions'), actions: true, className: 'whitespace-nowrap',
      cell: (o) => {
        const working = actions.busy === o.id;
        // The pointed-at order may have moved on, so its buttons follow its own status.
        const rowMode = o.id !== focus ? (mode === 'active' && cancelled ? 'none' : mode)
          : o.status === 'CONFIRMED' || o.status === 'PENDING_PAYMENT' ? 'active' : o.status === 'SHIPPED' ? 'shipping' : 'none';
        if (rowMode === 'active') {
          return (
            <span className="flex flex-wrap items-center gap-1.5 md:flex-nowrap">
              {/* A branch pickup order is handed over directly; a delivery order goes to the shipping company first. */}
              {o.fulfillmentMethod === 'PICKUP'
                ? <Button size="sm" disabled={working} onClick={() => setPending({ order: o, action: 'DELIVERED' })}>{t('ordDeliverBtn')}</Button>
                : <Button size="sm" disabled={working} onClick={() => setPending({ order: o, action: 'SHIPPED' })}>{t('ordShipBtn')}</Button>}
              <ConfirmOrderWhatsAppButton order={o} onMarked={list.reload} />
              {isAdmin ? <Button size="sm" variant="outline" className="border-red-200 text-red-700 hover:bg-red-50" disabled={working} onClick={() => setPending({ order: o, action: 'CANCELLED' })}>{t('ordCancelBtn')}</Button> : null}
            </span>
          );
        }
        // A shipped order can still come back (the customer refused it, or the shipping company returned it).
        if (rowMode === 'shipping') {
          return (
            <span className="flex flex-wrap gap-2">
              <Button size="sm" disabled={working} onClick={() => setPending({ order: o, action: 'DELIVERED' })}>{t('ordDeliverBtn')}</Button>
              <Button size="sm" variant="danger" disabled={working} onClick={() => setPending({ order: o, action: 'RETURNED' })}>{t('ordReturnBtn')}</Button>
            </span>
          );
        }
        if (rowMode === 'sales') return <Button size="sm" variant="danger" disabled={working} onClick={() => setPending({ order: o, action: 'RETURNED' })}>{t('ordReturnBtn')}</Button>;
        return null;
      },
    },
  ];
  // The column only holds buttons on the active and sales screens.
  const shown = mode === 'returns' || (mode === 'active' && cancelled) ? columns.filter((c) => c.key !== 'actions') : columns;

  const tab = (on: boolean) => `inline-flex h-10 items-center rounded-xl border px-4 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-brand-ink ${on ? 'border-brand-ink bg-brand-ink text-brand-bone' : 'border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`;

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t(mode === 'active' || mode === 'shipping' ? COPY[mode].title : COPY.sales.title)} subtitle={t(COPY[mode].sub)}
        actions={
          <>
          {mode === 'active' && isAdmin ? <Button variant="secondary" onClick={() => setTemplateOpen(true)}>{t('ordConfirmMsgBtn')}</Button> : null}
          <ExportButton<Order>
            path="/orders"
            params={{ view, fulfillment, whatsapp, from: badRange ? '' : from, to: badRange ? '' : to }}
            filename={`orders-${view}`}
            columns={[
              { header: t('admOrderNo'), value: (o) => o.orderNumber },
              { header: t('exDate'), value: (o) => o.createdAt.slice(0, 10) },
              { header: t('admCustomer'), value: (o) => o.customer?.fullName || o.guestName || t('admGuest') },
              { header: t('admPhone'), value: (o) => o.customer?.phone || o.guestPhone, phone: true },
              { header: t('exItems'), value: (o) => o.items.map((i) => `${i.product ? partName(i.product.translations, i.product.sku) : '—'} x${i.quantity}`).join(' | ') },
              { header: t('admTotal'), value: (o) => Number(o.total) },
              { header: t('exFulfillment'), value: (o) => (o.fulfillmentMethod === 'PICKUP' ? t('branchPickup') : t('homeDelivery')) },
              { header: t('admFilterStatus'), value: (o) => o.status },
              { header: dateHeader, value: (o) => (dateOf(o) ? String(dateOf(o)).slice(0, 10) : '') },
            ]}
          />
          </>
        }
      />
      {focus ? <FocusBanner ready={!list.loading} missing={list.missing} /> : null}
      {mode === 'sales' || mode === 'returns' ? (
        <FilterBar>
          <button type="button" aria-pressed={mode === 'sales'} className={tab(mode === 'sales')} onClick={() => { setGroup('sales'); setPage(1); }}>{t('ordTabSales')}</button>
          <button type="button" aria-pressed={mode === 'returns'} className={tab(mode === 'returns')} onClick={() => { setGroup('returns'); setPage(1); }}>{t('ordTabReturns')}</button>
        </FilterBar>
      ) : null}
      {mode === 'active' ? (
        <FilterBar>
          <button type="button" aria-pressed={!cancelled} className={tab(!cancelled)} onClick={() => { setCancelled(false); setPage(1); }}>{t('ordViewActive')}</button>
          <button type="button" aria-pressed={cancelled} className={tab(cancelled)} onClick={() => { setCancelled(true); setPage(1); }}>{t('ordViewCancelled')}</button>
        </FilterBar>
      ) : null}
      <FilterBar>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('ordDateFrom')}
          <input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className={filterControl} dir="ltr" />
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('ordDateTo')}
          <input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1); }} className={filterControl} dir="ltr" />
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('ordFulfillment')}
          <select suppressHydrationWarning value={fulfillment} onChange={(e) => { setFulfillment(e.target.value as '' | 'PICKUP' | 'DELIVERY'); setPage(1); }} className={filterControl}>
            <option value="">{t('ordFulfillAll')}</option>
            <option value="PICKUP">{t('branchPickup')}</option>
            <option value="DELIVERY">{t('ordViaShipping')}</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('ordWaFilter')}
          <select suppressHydrationWarning value={whatsapp} onChange={(e) => { setWhatsapp(e.target.value as '' | 'confirmed' | 'pending'); setPage(1); }} className={filterControl}>
            <option value="">{t('ordFulfillAll')}</option>
            <option value="confirmed">{t('wacBadge')}</option>
            <option value="pending">{t('wacPending')}</option>
          </select>
        </label>
        {from || to ? <button type="button" className={tab(false)} onClick={() => { setFrom(''); setTo(''); setPage(1); }}>{t('ordDateClear')}</button> : null}
        <span className="text-xs text-muted">{badRange ? <span role="alert" className="font-bold text-red-700">{t('ordDateBad')}</span> : t('ordDateNote')}</span>
      </FilterBar>
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(list.total))}</p> : null}
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <DataTable rows={list.items} columns={shown} rowClass={(o) => (o.id === focus ? FOCUS_ROW : '')} cardClass={(o) => (o.id === focus ? FOCUS_CARD : '')} />
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>
      {templateOpen ? <ConfirmationTemplateDialog kind="order" onClose={() => setTemplateOpen(false)} /> : null}
      {openId ? <OrderDetailsDialog orderId={openId} onClose={() => { setOpenId(null); list.reload(); }} /> : null}
      {pending ? (
        <ConfirmDialog
          title={`${t(CONFIRM[pending.action].title)} · ${pending.order.orderNumber}`}
          message={t(CONFIRM[pending.action].ask)}
          confirmLabel={t(CONFIRM[pending.action].title)}
          tone={CONFIRM[pending.action].tone}
          busy={actions.busy === pending.order.id}
          onConfirm={() => void confirm()}
          onClose={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}
