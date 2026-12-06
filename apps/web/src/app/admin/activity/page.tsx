'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import { actionLabel } from '@/lib/audit-actions';
import { formatDateTime } from '@/lib/format';
import { useAdminList } from '@/lib/use-admin-list';
import { useLocale } from '@/components/LocaleProvider';
import type { TranslationKey } from '@/lib/i18n';
import { Button } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { canUse, useAdminRoles } from '@/components/admin/AdminContext';
import { Column, DataTable, FilterBar, ListState, PageHeader, Pager, filterControl } from '@/components/admin/kit';

type Who = { id: string; email: string; firstName?: string | null; lastName?: string | null };
type Entry = {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  createdAt: string;
  user?: Who | null;
  metadata?: { outcome?: string; ip?: string; bodyFields?: string[]; needed?: string[]; emailHash?: string; snapshot?: unknown } | null;
};
type Facets = { entityTypes: string[]; users: Who[] };

const ADMINS = ['SUPER_ADMIN', 'ADMIN'] as const;
const PAGE = 30;
const EXPORT_PAGE = 200;
const EXPORT_MAX_PAGES = 25; // 5,000 entries at most
const KINDS: { value: string; label: TranslationKey }[] = [
  { value: '', label: 'actvKindAll' },
  { value: 'changes', label: 'actvKindChanges' },
  { value: 'denied', label: 'actvKindDenied' },
  { value: 'login', label: 'actvKindLogin' },
  { value: 'login_failed', label: 'actvKindFailed' },
];

const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const csvCell = (v: string | number) => {
  const text = String(v);
  // A cell that starts with = + - or @ would be run as a formula by a spreadsheet, so it is marked as text.
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};
const whoName = (u?: Who | null) => (u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email : '');

/** How an entry ended: refused (a role was missing), a failed or successful sign-in, or an ordinary done change. */
function resultOf(e: Entry): 'denied' | 'failed' | 'signedIn' | 'ok' {
  if (e.metadata?.outcome === 'denied') return 'denied';
  if (e.action === 'auth.login_failed') return 'failed';
  if (e.action === 'auth.login') return 'signedIn';
  return 'ok';
}
const RESULT_LABEL: Record<ReturnType<typeof resultOf>, TranslationKey> = { denied: 'actvResultDenied', failed: 'actvResultFailed', signedIn: 'actvResultSignedIn', ok: 'actvResultOk' };
const RESULT_TONE: Record<ReturnType<typeof resultOf>, string> = {
  denied: 'bg-red-50 text-red-700 ring-red-200',
  failed: 'bg-amber-50 text-amber-800 ring-amber-200',
  signedIn: 'bg-slate-100 text-slate-700 ring-slate-200',
  ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};

export default function ActivityPage() {
  const { t } = useLocale();
  const roles = useAdminRoles();
  if (!canUse(roles, ADMINS)) {
    return (
      <div className="container-xl py-8">
        <PageHeader title={t('actvTitle')} />
        <p className="mt-6 rounded-2xl border border-border bg-card p-6 text-center text-muted">{t('actvNoAccess')}</p>
      </div>
    );
  }
  return <ActivityContent />;
}

function ActivityContent() {
  const { t, locale } = useLocale();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState('');
  const [userId, setUserId] = useState('');
  const [entityType, setEntityType] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Entry | null>(null);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);

  const badRange = Boolean(from && to && from > to);
  const params = { kind, userId, entityType, from: badRange || !DAY.test(from) ? '' : from, to: badRange || !DAY.test(to) ? '' : to };
  const list = useAdminList<Entry>('/audit-logs', { page, limit: PAGE, ...params });

  useEffect(() => {
    let alive = true;
    apiGet<Facets>('/audit-logs/facets').then((d) => alive && setFacets(d)).catch(() => alive && setFacets({ entityTypes: [], users: [] }));
    return () => {
      alive = false;
    };
  }, []);

  const filtered = Boolean(from || to || kind || userId || entityType);
  const change = (fn: () => void) => () => {
    fn();
    setPage(1);
  };
  // A refused attempt is never worded as if it had happened: it shows the route that was tried.
  const sentence = (e: Entry) => {
    if (resultOf(e) === 'denied') return `${t('actvDeniedAttempt')} ${e.action}`;
    const key = actionLabel(e.action);
    return key ? t(key) : e.action;
  };
  const plain = (e: Entry) => resultOf(e) !== 'denied' && Boolean(actionLabel(e.action));

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportFailed(false);
    try {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
      const all: Entry[] = [];
      for (let p = 1; p <= EXPORT_MAX_PAGES; p++) {
        const res = await apiGet<{ items: Entry[]; total: number }>(`/audit-logs?${qs.toString()}&limit=${EXPORT_PAGE}&page=${p}`);
        all.push(...res.items);
        if (all.length >= res.total || res.items.length === 0) break;
      }
      const head = [t('actvColTime'), t('actvColStaff'), t('actvColAction'), t('actvRouteLabel'), t('actvColEntity'), t('actvEntityId'), t('actvColResult')].map(csvCell).join(',');
      const lines = all.map((e) => [e.createdAt, whoName(e.user) || t('actvUnknownStaff'), sentence(e), e.action, e.entityType, e.entityId ?? '', t(RESULT_LABEL[resultOf(e)])].map(csvCell).join(','));
      // The BOM makes Excel read the file as UTF-8, so Arabic text is not garbled.
      const blob = new Blob([`﻿${[head, ...lines].join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<Entry>[] = [
    {
      key: 'time', header: t('actvColTime'), primary: true,
      cell: (e) => (
        <button type="button" onClick={() => setOpen(e)} className="text-start font-semibold text-brand-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
          {formatDateTime(e.createdAt, locale)}
        </button>
      ),
    },
    { key: 'staff', header: t('actvColStaff'), cell: (e) => <span className="font-semibold text-brand-ink">{whoName(e.user) || <span className="font-normal text-muted">{t('actvUnknownStaff')}</span>}</span> },
    { key: 'action', header: t('actvColAction'), cell: (e) => <span className={plain(e) ? '' : 'font-mono text-xs'} dir={plain(e) ? undefined : 'ltr'}>{sentence(e)}</span> },
    { key: 'entity', header: t('actvColEntity'), cell: (e) => <span className="text-xs text-muted" dir="ltr">{e.entityType}</span> },
    {
      key: 'result', header: t('actvColResult'),
      cell: (e) => {
        const r = resultOf(e);
        return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${RESULT_TONE[r]}`}>{t(RESULT_LABEL[r])}</span>;
      },
    },
  ];

  return (
    <div className="container-xl py-6 md:py-8">
      <PageHeader
        title={t('actvTitle')}
        subtitle={t('actvSub')}
        actions={<Button variant="secondary" onClick={() => void exportCsv()} disabled={exporting || list.total === 0} aria-busy={exporting}>{exporting ? t('actvExporting') : t('actvExport')}</Button>}
      />
      <FilterBar>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('actvFrom')}
          <input type="date" value={from} max={to || undefined} onChange={(e) => change(() => setFrom(e.target.value))()} className={filterControl} dir="ltr" />
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('actvTo')}
          <input type="date" value={to} min={from || undefined} onChange={(e) => change(() => setTo(e.target.value))()} className={filterControl} dir="ltr" />
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('actvKind')}
          <select value={kind} onChange={(e) => change(() => setKind(e.target.value))()} className={filterControl}>
            {KINDS.map((k) => <option key={k.value} value={k.value}>{t(k.label)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('actvStaff')}
          <select value={userId} onChange={(e) => change(() => setUserId(e.target.value))()} className={`${filterControl} max-w-56`}>
            <option value="">{t('actvAllStaff')}</option>
            {(facets?.users ?? []).map((u) => <option key={u.id} value={u.id}>{whoName(u)}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm font-bold text-brand-ink">{t('actvEntity')}
          <select value={entityType} onChange={(e) => change(() => setEntityType(e.target.value))()} className={filterControl} dir="ltr">
            <option value="">{t('actvAllEntities')}</option>
            {(facets?.entityTypes ?? []).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {filtered ? (
          <button type="button" className="inline-flex h-10 items-center rounded-xl border border-border bg-card px-4 text-sm font-bold text-brand-ink hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink" onClick={() => { setFrom(''); setTo(''); setKind(''); setUserId(''); setEntityType(''); setPage(1); }}>{t('actvClear')}</button>
        ) : null}
        {badRange ? <span role="alert" className="text-xs font-bold text-red-700">{t('actvDateBad')}</span> : null}
      </FilterBar>
      {exportFailed ? <p role="alert" className="mt-3 text-sm font-semibold text-red-700">{t('actvExportFailed')}</p> : null}
      {!list.loading && !list.failed ? <p className="mt-4 text-sm text-muted" aria-live="polite">{t('actvCount').replace('{n}', String(list.total))}</p> : null}
      <ListState loading={list.loading} failed={list.failed} empty={list.items.length === 0} onRetry={list.reload}>
        <DataTable rows={list.items} columns={columns} />
        <Pager page={page} totalPages={list.totalPages} onPage={setPage} />
      </ListState>
      {open ? <EntryDialog entry={open} sentence={sentence(open)} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function EntryDialog({ entry, sentence, onClose }: { entry: Entry; sentence: string; onClose: () => void }) {
  const { t, locale } = useLocale();
  const r = resultOf(entry);
  const m = entry.metadata ?? {};
  const row = (label: string, value: React.ReactNode) => (
    <div className="grid gap-1 py-2.5 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-sm font-bold text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-sm text-brand-ink">{value}</dd>
    </div>
  );
  return (
    <Modal title={sentence} onClose={onClose} size="lg">
      <div className="p-5 md:p-6">
        <dl className="divide-y divide-border">
          {row(t('actvColTime'), formatDateTime(entry.createdAt, locale))}
          {row(t('actvColStaff'), entry.user ? <span><bdi>{whoName(entry.user)}</bdi> <bdi className="text-muted" dir="ltr">({entry.user.email})</bdi></span> : t('actvUnknownStaff'))}
          {row(t('actvColResult'), <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${RESULT_TONE[r]}`}>{t(RESULT_LABEL[r])}</span>)}
          {row(t('actvRouteLabel'), <span className="font-mono text-xs" dir="ltr">{entry.action}</span>)}
          {row(t('actvColEntity'), <span dir="ltr">{entry.entityType}</span>)}
          {entry.entityId ? row(t('actvEntityId'), <span className="font-mono text-xs" dir="ltr">{entry.entityId}</span>) : null}
          {m.ip ? row(t('actvIp'), <span className="font-mono text-xs" dir="ltr">{m.ip}</span>) : null}
          {m.emailHash ? row(t('actvEmailRef'), <span className="font-mono text-xs" dir="ltr">{m.emailHash}</span>) : null}
          {m.needed?.length ? row(t('actvNeeded'), <span dir="ltr">{m.needed.join(', ')}</span>) : null}
          {m.bodyFields?.length ? row(t('actvFields'), <span className="font-mono text-xs" dir="ltr">{m.bodyFields.join(', ')}</span>) : null}
        </dl>
        {m.snapshot ? (
          <div className="mt-4">
            <h3 className="text-sm font-extrabold text-brand-ink">{t('actvSnapshot')}</h3>
            <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-border bg-card p-3 text-xs leading-relaxed" dir="ltr">{JSON.stringify(m.snapshot, null, 2)}</pre>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
