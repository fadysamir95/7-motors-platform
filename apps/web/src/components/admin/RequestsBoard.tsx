'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiPatch } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import { showToast } from '@/lib/toast';
import { useFocusedList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import { Column, DataTable, FilterBar, ListState, PageHeader, Pager, Qty, StatusSelect, filterControl } from '@/components/admin/kit';
import { CloseIcon } from '@/components/ui/Icons';
import FocusBanner, { FOCUS_CARD, FOCUS_ROW, useFocus } from '@/components/admin/FocusBanner';
import ExportButton from '@/components/admin/ExportButton';
import ConfirmationTemplateDialog from '@/components/admin/ConfirmationTemplateDialog';
import ContractWhatsAppButton from '@/components/admin/ContractWhatsAppButton';
import { Button } from '@/components/ui/Button';

type Request = {
  id: string;
  businessName: string;
  contactPerson: string;
  phone: string;
  whatsapp?: string | null;
  address?: string | null;
  businessType?: string | null;
  status: string;
  createdAt: string;
  notes?: string | null;
  items: { id: string; productName?: string | null; partCode?: string | null; quantity: number }[];
};

const NEXT: Record<string, string[]> = {
  NEW: ['CONTACTED', 'REJECTED'],
  CONTACTED: ['QUOTATION_SENT', 'REJECTED', 'CLOSED'],
  QUOTATION_SENT: ['NEGOTIATION', 'APPROVED', 'REJECTED', 'CLOSED'],
  NEGOTIATION: ['APPROVED', 'REJECTED', 'CLOSED'],
  APPROVED: ['CLOSED'],
};

/** One page per kind of request; `type` is the API's list filter. */
const PAGES = {
  wholesale: { title: 'apNavTraders', sub: 'rqSubWholesale', file: 'trader-requests' },
  contracts: { title: 'apNavContracts', sub: 'rqSubContracts', file: 'maintenance-contracts' },
  parts: { title: 'apNavPartRequests', sub: 'rqSubParts', file: 'part-requests' },
  alerts: { title: 'apNavStockAlerts', sub: 'rqSubAlerts', file: 'stock-alerts' },
  cars: { title: 'apNavCarInterest', sub: 'rqSubCars', file: 'car-interest' },
} as const;

export type RequestPage = keyof typeof PAGES;

function Board({ type }: { type: RequestPage }) {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const focus = useFocus();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const list = useFocusedList<Request>('/wholesale/requests', { page, limit: 20, status, type }, focus ? { params: { id: focus, type }, match: (r) => r.id === focus } : null, page === 1 && !status);

  const move = async (r: Request, next: string) => {
    if (busy) return;
    const previous = r.status;
    setBusy(r.id);
    list.update(r.id, { status: next });
    try {
      await apiPatch(`/wholesale/requests/${r.id}/status`, { status: next });
      showToast({ message: t('admStatusChanged') });
    } catch {
      list.update(r.id, { status: previous });
      showToast({ message: t('admStatusFailed'), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  // A car or back-in-stock request is always for one, so there is nothing to count.
  const counted = type !== 'cars' && type !== 'alerts';

  const columns: Column<Request>[] = [
    {
      key: 'who', header: t('admBusiness'), primary: true,
      cell: (r) => (
        <span className="block">
          <span className="block font-extrabold text-brand-ink">{r.businessName}</span>
          <span className="block text-xs text-muted">{r.contactPerson}</span>
          {r.address ? <span className="mt-0.5 block max-w-xs text-xs text-muted">{r.address}</span> : null}
        </span>
      ),
    },
    {
      key: 'phone', header: t('admPhone'),
      cell: (r) => (
        <span className="block">
          <span dir="ltr" style={{ textAlign: 'start' }} className="block">{r.phone}</span>
          {r.businessType === 'MAINTENANCE_CONTRACT' ? (
            <>
              {r.whatsapp ? <span className="block text-xs text-muted">{t('mcWhatsapp')}: <bdi dir="ltr">{r.whatsapp}</bdi></span> : null}
              <span className="mt-1.5 block"><ContractWhatsAppButton request={r} /></span>
            </>
          ) : null}
        </span>
      ),
    },
    {
      key: 'items', header: t('admRequested'),
      cell: (r) => (
        <ul className="max-w-xs space-y-0.5">
          {r.items.slice(0, 3).map((i) => (
            <li key={i.id} className="flex min-h-7 items-center justify-end gap-2 text-sm md:justify-start">
              <span className="line-clamp-1 font-semibold text-brand-ink">{i.productName || i.partCode || '—'}</span>
              {/* Phones have no quantity column, so the number sits beside its line. */}
              {counted ? <span className="md:hidden"><Qty value={i.quantity} /></span> : null}
            </li>
          ))}
          {r.items.length > 3 ? <li className="text-xs text-muted">{t('admMoreItems').replace('{n}', String(r.items.length - 3))}</li> : null}
          {r.notes ? <li className="line-clamp-2 text-xs text-muted" title={r.notes}>{r.notes}</li> : null}
        </ul>
      ),
    },
    ...(counted ? [{
      key: 'qty', header: type === 'contracts' ? t('admCars') : t('admQty'), desktopOnly: true, className: 'w-24 !text-center',
      cell: (r: Request) => <ul className="space-y-0.5">{r.items.slice(0, 3).map((i) => <li key={i.id}><Qty value={i.quantity} /></li>)}</ul>,
    }] : []),
    { key: 'received', header: t('admReceived'), cell: (r) => <span className="whitespace-nowrap text-xs">{formatDateTime(r.createdAt, locale)}</span> },
    { key: 'status', header: t('admFilterStatus'), actions: true, cell: (r) => <StatusSelect kind="wholesale" value={r.status} options={NEXT[r.status] ?? []} disabled={busy === r.id} label={`${t('admFilterStatus')}: ${r.businessName}`} onChange={(next) => void move(r, next)} /> },
  ];

  const filtered = Boolean(status);

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader
        title={t(PAGES[type].title)}
        subtitle={t(PAGES[type].sub)}
        actions={
          <div className="flex flex-wrap gap-2">
          {type === 'contracts' ? <Button variant="secondary" onClick={() => setTemplateOpen(true)}>{t('mtContractEdit')}</Button> : null}
          <ExportButton<Request>
            path="/wholesale/requests"
            params={{ status, type }}
            filename={PAGES[type].file}
            columns={[
              { header: t('admBusiness'), value: (r) => r.businessName },
              { header: t('admCustomer'), value: (r) => r.contactPerson },
              { header: t('admPhone'), value: (r) => r.phone, phone: true },
              { header: t('exItems'), value: (r) => r.items.map((i) => `${i.productName || i.partCode || '—'} x${i.quantity}`).join(' | ') },
              { header: t('exNotes'), value: (r) => r.notes },
              { header: t('admReceived'), value: (r) => r.createdAt.slice(0, 10) },
              { header: t('admFilterStatus'), value: (r) => r.status },
            ]}
          />
          </div>
        }
      />
      {templateOpen ? <ConfirmationTemplateDialog kind="contract" onClose={() => setTemplateOpen(false)} /> : null}
      {focus ? <FocusBanner ready={!list.loading} missing={list.missing} /> : null}
      <FilterBar>
        <select suppressHydrationWarning aria-label={t('admFilterStatus')} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={filterControl}>
          <option value="">{t('admFilterAllStatuses')}</option>
          {Object.keys(STATUS.wholesale).map((s) => <option key={s} value={s}>{t(STATUS.wholesale[s].label)}</option>)}
        </select>
        {filtered ? (
          <button type="button" onClick={() => { setStatus(''); setPage(1); }} className="inline-flex items-center gap-1 text-sm font-bold text-brand-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">
            <CloseIcon width={14} height={14} />{t('admClearFilters')}
          </button>
        ) : null}
      </FilterBar>
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('admCount').replace('{n}', String(list.total))}</p> : null}
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <DataTable rows={list.items} columns={columns} rowClass={(r) => (r.id === focus ? FOCUS_ROW : '')} cardClass={(r) => (r.id === focus ? FOCUS_CARD : '')} />
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>
    </div>
  );
}

export default function RequestsBoard({ type }: { type: RequestPage }) {
  return (
    <Suspense fallback={null}>
      <Board type={type} />
    </Suspense>
  );
}
