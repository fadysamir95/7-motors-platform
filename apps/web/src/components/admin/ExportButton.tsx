'use client';
import { useState } from 'react';
import { apiGet } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import { Button } from '@/components/ui/Button';

export type ExportColumn<T> = {
  header: string;
  value: (row: T) => string | number | null | undefined;
  /** Digits written as ="0101..." so Excel keeps the leading zero. */
  phone?: boolean;
};

const PAGE = 100; // the API caps a page at 100
const MAX_ROWS = 10000;

/** One CSV cell. A cell that starts with = + - or @ would be run as a formula by a spreadsheet, so it is marked as text. */
const csvCell = (v: string | number | null | undefined) => {
  const text = v === null || v === undefined ? '' : String(v);
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};
const phoneCell = (v: string | number | null | undefined) => {
  const text = v === null || v === undefined ? '' : String(v);
  return /^\d+$/.test(text) ? `="${text}"` : csvCell(text);
};

/**
 * "Export CSV" for a staff table: fetches every row of the list (page by page, with the filters now on screen, up to
 * 10,000) and downloads it as a UTF-8 file with a byte-order mark so Excel reads Arabic correctly.
 */
export default function ExportButton<T>({
  path, params = {}, columns, filename, pageSize = PAGE, paged = true,
}: {
  path: string;
  params?: Record<string, string | number | boolean | undefined>;
  columns: ExportColumn<T>[];
  filename: string;
  pageSize?: number;
  /** False for lists the API returns whole, without page/limit. */
  paged?: boolean;
}) {
  const { t } = useLocale();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const all: T[] = [];
      for (let page = 1; all.length < MAX_ROWS; page++) {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && v !== false) qs.set(k, String(v));
        if (paged) {
          qs.set('page', String(page));
          qs.set('limit', String(pageSize));
        }
        const d = await apiGet(`${path}?${qs.toString()}`);
        const items: T[] = Array.isArray(d) ? d : d.items ?? [];
        all.push(...items);
        const total: number = Array.isArray(d) ? items.length : d.total ?? items.length;
        if (!paged || Array.isArray(d) || items.length === 0 || all.length >= total) break;
      }
      const head = columns.map((c) => csvCell(c.header)).join(',');
      const lines = all.map((r) => columns.map((c) => (c.phone ? phoneCell(c.value(r)) : csvCell(c.value(r)))).join(','));
      const blob = new Blob([`\uFEFF${[head, ...lines].join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${filename}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button variant="outline" size="sm" onClick={() => void run()} disabled={busy}>{busy ? t('cuExporting') : t('rpExport')}</Button>
      {failed ? <span role="alert" className="text-xs font-semibold text-red-700">{t('exFail')}</span> : null}
    </span>
  );
}
