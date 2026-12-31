'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiPatch } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { STATUS } from '@/lib/admin-status';
import type { TranslationKey } from '@/lib/i18n';
import { showToast } from '@/lib/toast';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import { Column, DataTable, FilterBar, ListState, PageHeader, Pager, StatusSelect, filterControl } from '@/components/admin/kit';
import { CloseIcon } from '@/components/ui/Icons';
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

/** The request types with their own label; anything else is a wholesale request. */
const TYPE_LABEL: Record<string, TranslationKey> = { PARTS_REQUEST: 'admTypeParts', STOCK_ALERT: 'admTypeAlert', CAR_INTEREST: 'admTypeCar', MAINTENANCE_CONTRACT: 'admTypeContract' };

function WholesaleContent() {
  const { t, locale } = useLocale();
  const params = useSearchParams();
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const list = useAdminList<Request>('/wholesale/requests', { page, limit: 20, status, type });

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
    { key: 'type', header: t('admType'), cell: (r) => <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${TYPE_LABEL[r.businessType ?? ''] ? 'bg-brand-lime/40 text-brand-ink' : 'bg-slate-200 text-brand-ink/70'}`}>{t(TYPE_LABEL[r.businessType ?? ''] ?? 'admTypeWholesale')}</span> },
    {
      key: 'items', header: t('admRequested'),
      cell: (r) => (
        <ul className="max-w-xs space-y-0.5">
          {r.items.slice(0, 3).map((i) => (
            <li key={i.id} className="line-clamp-1 text-sm">
              <span className="font-semibold text-brand-ink">{i.productName || i.partCode || '—'}</span>
              <span className="text-muted" dir="ltr"> ×{i.quantity}</span>
            </li>
          ))}
          {r.items.length > 3 ? <li className="text-xs text-muted">{t('admMoreItems').replace('{n}', String(r.items.length - 3))}</li> : null}
          {r.notes ? <li className="line-clamp-2 text-xs text-muted" title={r.notes}>{r.notes}</li> : null}
        </ul>
      ),
    },
    { key: 'received', header: t('admReceived'), cell: (r) => <span className="whitespace-nowrap text-xs">{formatDateTime(r.createdAt, locale)}</span> },
    { key: 'status', header: t('admFilterStatus'), actions: true, cell: (r) => <StatusSelect kind="wholesale" value={r.status} options={NEXT[r.status] ?? []} disabled={busy === r.id} label={`${t('admFilterStatus')}: ${r.businessName}`} onChange={(next) => void move(r, next)} /> },
  ];

  const filtered = Boolean(status);
  const tabs: [string, TranslationKey][] = [['', 'admTabAll'], ['wholesale', 'admTypeWholesale'], ['parts', 'admTypeParts'], ['alerts', 'admTypeAlert'], ['cars', 'admTypeCar'], ['contracts', 'admTypeContract']];

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader
        title={t('admWholesaleTitle')}
        subtitle={t('admWholesaleSub')}
        actions={
          <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setTemplateOpen(true)}>{t('mtContractEdit')}</Button>
          <ExportButton<Request>
            path="/wholesale/requests"
            params={{ status, type }}
            filename="requests"
            columns={[
              { header: t('admBusiness'), value: (r) => r.businessName },
              { header: t('admCustomer'), value: (r) => r.contactPerson },
              { header: t('admPhone'), value: (r) => r.phone, phone: true },
              { header: t('admType'), value: (r) => r.businessType },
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
      <div role="group" aria-label={t('admType')} className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {tabs.map(([v, label]) => (
          <button key={v || 'all'} type="button" aria-pressed={type === v} onClick={() => { setType(v); setPage(1); }} className={`whitespace-nowrap rounded-full border px-4 py-2 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${type === v ? 'border-brand-ink bg-brand-ink text-white' : 'border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`}>{t(label)}</button>
        ))}
      </div>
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
        <DataTable rows={list.items} columns={columns} />
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>
    </div>
  );
}

export default function AdminWholesalePage() {
  return (
    <Suspense fallback={null}>
      <WholesaleContent />
    </Suspense>
  );
}
