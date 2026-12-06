'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatDateTime, formatPrice } from '@/lib/format';
import { partName } from '@/lib/part-name';
import { showToast } from '@/lib/toast';
import { OrderAction, useOrderActions } from '@/lib/order-actions';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import type { TranslationKey } from '@/lib/i18n';
import { Button } from '@/components/ui/Button';
import { Column, DataTable, FilterBar, ListState, filterControl, PageHeader, Pager, StatusBadge } from '@/components/admin/kit';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import OrderDetailsDialog from '@/components/admin/OrderDetailsDialog';

type Order = {
  id: string;
  orderNumber: string;
  status: string;
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  total: string | number;
  createdAt: string;
  shippedAt?: string | null;
  returnedAt?: string | null;
  cancelledAt?: string | null;
  guestName?: string | null;
  guestPhone?: string | null;
  customer?: { fullName?: string | null; phone?: string | null } | null;
  items: { id: string; quantity: number; product?: { sku: string; translations?: { locale: string; name: string }[] } | null }[];
};

/** Which orders a board shows: the ones being handled, the sales (shipped), or the returns. Cancelled ones are a second tab of the first. */
export type BoardMode = 'active' | 'sales' | 'returns';

const COPY: Record<BoardMode, { title: TranslationKey; sub: TranslationKey }> = {
  active: { title: 'admOrdersTitle', sub: 'admOrdersSub' },
  sales: { title: 'ordSalesTitle', sub: 'ordSalesSub' },
  returns: { title: 'ordReturnsTitle', sub: 'ordReturnsSub' },
};

const CONFIRM: Record<OrderAction, { title: TranslationKey; ask: TranslationKey; done: TranslationKey; tone: 'primary' | 'danger' }> = {
  SHIPPED: { title: 'ordShipBtn', ask: 'ordShipAsk', done: 'ordShippedToast', tone: 'primary' },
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
  const params = useSearchParams();
  // The dashboard links here with ?from=&to= (Cairo days); anything that is not YYYY-MM-DD is ignored.
  const [from, setFrom] = useState(dayParam(params.get("from")));
  const [to, setTo] = useState(dayParam(params.get("to")));
  const badRange = Boolean(from && to && from > to);
  // Sales history and returns are one screen with two tabs; `start` only picks the tab it opens on.
  const [group, setGroup] = useState<BoardMode>(start);
  const mode: BoardMode = start === 'active' ? 'active' : group;
  const [cancelled, setCancelled] = useState(false);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ order: Order; action: OrderAction } | null>(null);
  const actions = useOrderActions();
  const view = mode === 'active' && cancelled ? 'cancelled' : mode;
  const list = useAdminList<Order>('/orders', { page, limit: 20, view, from: badRange ? '' : from, to: badRange ? '' : to });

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
  const dateOf = (o: Order) => (view === 'returns' ? o.returnedAt : view === 'sales' ? o.shippedAt ?? o.createdAt : view === 'cancelled' ? o.cancelledAt : null);
  const dateHeader = view === 'returns' ? t('ordReturnedOn') : view === 'sales' ? t('ordShippedOn') : t('ordCancelledOn');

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
    { key: 'items', header: t('admItems'), cell: (o) => <span className="line-clamp-2">{itemName(o)} <span className="text-xs text-muted">· {t('ordQty')} <span dir="ltr">{units(o)}</span></span></span> },
    { key: 'total', header: t('admTotal'), cell: (o) => <span className="font-extrabold text-brand-ink" dir="ltr">{formatPrice(o.total, locale)}</span> },
    { key: 'fulfillment', header: t('ordFulfillment'), cell: (o) => <span className="text-xs">{o.fulfillmentMethod === 'PICKUP' ? t('branchPickup') : t('homeDelivery')}</span> },
    ...(mode === 'active' && !cancelled ? [] : [{ key: 'date', header: dateHeader, cell: (o: Order) => <span className="text-xs">{dateOf(o) ? formatDateTime(dateOf(o) as string, locale) : '—'}</span> }]),
    { key: 'status', header: t('admFilterStatus'), cell: (o) => <StatusBadge kind="order" status={o.status} /> },
    {
      key: 'actions', header: t('ordActions'), actions: true,
      cell: (o) => {
        const working = actions.busy === o.id;
        if (mode === 'active' && !cancelled) {
          return (
            <span className="flex flex-wrap gap-2">
              <Button size="sm" disabled={working} onClick={() => setPending({ order: o, action: 'SHIPPED' })}>{t('ordShipBtn')}</Button>
              <Button size="sm" variant="danger" disabled={working} onClick={() => setPending({ order: o, action: 'CANCELLED' })}>{t('ordCancelBtn')}</Button>
            </span>
          );
        }
        if (mode === 'sales') return <Button size="sm" variant="danger" disabled={working} onClick={() => setPending({ order: o, action: 'RETURNED' })}>{t('ordReturnBtn')}</Button>;
        return null;
      },
    },
  ];
  // The column only holds buttons on the active and sales screens.
  const shown = mode === 'returns' || (mode === 'active' && cancelled) ? columns.filter((c) => c.key !== 'actions') : columns;

  const tab = (on: boolean) => `inline-flex h-10 items-center rounded-xl border px-4 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-brand-ink ${on ? 'border-brand-ink bg-brand-ink text-brand-bone' : 'border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`;

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader title={t(mode === 'active' ? COPY.active.title : COPY.sales.title)} subtitle={t(COPY[mode].sub)} />
      {mode !== 'active' ? (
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
        {from || to ? <button type="button" className={tab(false)} onClick={() => { setFrom(''); setTo(''); setPage(1); }}>{t('ordDateClear')}</button> : null}
        <span className="text-xs text-muted">{badRange ? <span role="alert" className="font-bold text-red-700">{t('ordDateBad')}</span> : t('ordDateNote')}</span>
      </FilterBar>
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(list.total))}</p> : null}
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <DataTable rows={list.items} columns={shown} />
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>
      {openId ? <OrderDetailsDialog orderId={openId} onClose={() => setOpenId(null)} /> : null}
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
