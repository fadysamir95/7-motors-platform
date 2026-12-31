'use client';
import type { ReactNode } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { Skeleton } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { statusInfo, type StatusKind, type Tone } from '@/lib/admin-status';

/** Shared building blocks of the staff screens, so every list looks and behaves the same. */

const TONE: Record<Tone, string> = {
  green: 'bg-green-100 text-green-800',
  amber: 'bg-amber-100 text-amber-900',
  blue: 'bg-brand-ink/10 text-brand-ink',
  red: 'bg-red-100 text-red-800',
  gray: 'bg-slate-200 text-brand-ink/70',
};
const DOT: Record<Tone, string> = { green: 'bg-green-600', amber: 'bg-amber-500', blue: 'bg-brand-ink', red: 'bg-red-600', gray: 'bg-slate-400' };

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold text-brand-ink md:text-3xl">{title}</h1>
        {subtitle ? <p className="mt-1 text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** A quantity, the same in every table. */
export function Qty({ value }: { value: number }) {
  return <span className="inline-flex h-7 min-w-9 items-center justify-center rounded-lg border border-border bg-slate-100 px-2 text-sm font-extrabold tabular-nums text-brand-ink" dir="ltr">{value}</span>;
}

export function StatusBadge({ kind, status }: { kind: StatusKind; status: string }) {
  const { t } = useLocale();
  const { label, tone } = statusInfo(kind, status);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${TONE[tone]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} aria-hidden="true" />
      {t(label)}
    </span>
  );
}

/** A native select dressed as the status pill: easy on touch screens and fully accessible. */
export function StatusSelect({
  kind,
  value,
  options,
  disabled,
  label,
  onChange,
}: {
  kind: StatusKind;
  value: string;
  options: readonly string[];
  disabled?: boolean;
  label: string;
  onChange: (next: string) => void;
}) {
  const { t } = useLocale();
  const { tone } = statusInfo(kind, value);
  const list = options.includes(value) ? options : [value, ...options];
  return (
    <select
      suppressHydrationWarning
      aria-label={label}
      value={value}
      disabled={disabled || list.length < 2}
      onChange={(e) => onChange(e.target.value)}
      className={`h-9 max-w-full rounded-full border-0 py-0 ps-3 pe-8 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:cursor-default disabled:opacity-100 ${TONE[tone]}`}
    >
      {list.map((s) => (
        <option key={s} value={s}>{t(statusInfo(kind, s).label)}</option>
      ))}
    </select>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-3">{children}</div>;
}

export const filterControl = 'h-11 rounded-xl border border-border bg-card px-3.5 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** Loading, error and empty states in one place; children render only when there is something to show. */
export function ListState({
  loading,
  failed,
  empty,
  onRetry,
  rows = 6,
  children,
}: {
  loading: boolean;
  failed: boolean;
  empty: boolean;
  onRetry: () => void;
  rows?: number;
  children: ReactNode;
}) {
  const { t } = useLocale();
  if (loading) return <div className="mt-4 space-y-2" aria-busy="true">{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>;
  if (failed) {
    return (
      <div role="alert" className="mt-4 rounded-2xl bg-red-50 p-6 text-center">
        <p className="font-semibold text-red-800">{t('admLoadError')}</p>
        <Button className="mt-4" onClick={onRetry}>{t('partsRetry')}</Button>
      </div>
    );
  }
  if (empty) {
    return (
      <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-card p-10 text-center">
        <p className="text-lg font-extrabold text-brand-ink">{t('admEmpty')}</p>
        <p className="mt-1 text-muted">{t('admEmptyHint')}</p>
      </div>
    );
  }
  return <>{children}</>;
}

export function Pager({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  const { t } = useLocale();
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pagination" className="mt-5 flex items-center justify-between gap-3">
      <Button variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t('apPrev')}</Button>
      <span className="text-sm font-bold text-brand-ink">{t('apPageOf').replace('{a}', String(page)).replace('{b}', String(totalPages))}</span>
      <Button variant="outline" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>{t('apNext')}</Button>
    </nav>
  );
}

export type Column<T> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Shown as the card title on phones. */
  primary?: boolean;
  /** Shown at the bottom of the card on phones (buttons, status changer). */
  actions?: boolean;
  /** A column the phone card leaves out (its value is shown inside another cell there). */
  desktopOnly?: boolean;
  className?: string;
};

/** A table on wide screens and a stack of cards on phones, from the same column definitions. */
export function DataTable<T extends { id: string }>({ rows, columns, rowClass, cardClass }: { rows: T[]; columns: Column<T>[]; rowClass?: (row: T) => string; cardClass?: (row: T) => string }) {
  const primary = columns.filter((c) => c.primary);
  const actions = columns.filter((c) => c.actions);
  const details = columns.filter((c) => !c.primary && !c.actions && !c.desktopOnly);
  return (
    <>
      <div className="mt-3 hidden overflow-x-auto rounded-2xl border border-border bg-card md:block">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-xs font-bold text-muted">
            <tr>{columns.map((c) => <th key={c.key} scope="col" className={`px-4 py-3 text-start ${c.className ?? ''}`}>{c.header}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id} className={`align-middle transition hover:bg-slate-50 ${rowClass?.(r) ?? ''}`}>
                {columns.map((c) => <td key={c.key} className={`px-4 py-3 ${c.className ?? ''}`}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-3 space-y-3 md:hidden">
        {rows.map((r) => (
          <li key={r.id} className={`rounded-2xl border border-border bg-card p-4 ${cardClass?.(r) ?? ''}`}>
            {primary.map((c) => <div key={c.key}>{c.cell(r)}</div>)}
            <dl className="mt-3 space-y-2 text-sm">
              {details.map((c) => (
                <div key={c.key} className="flex items-start justify-between gap-4">
                  <dt className="shrink-0 text-muted">{c.header}</dt>
                  <dd className="min-w-0 text-end font-semibold text-brand-ink">{c.cell(r)}</dd>
                </div>
              ))}
            </dl>
            {actions.length ? <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">{actions.map((c) => <div key={c.key}>{c.cell(r)}</div>)}</div> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Panel({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-border bg-card p-5 shadow-sm ${className}`}>
      {title ? <h2 className="text-base font-extrabold text-brand-ink">{title}</h2> : null}
      {children}
    </section>
  );
}
