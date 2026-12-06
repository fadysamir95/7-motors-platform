'use client';
import { useEffect, useRef, useState } from 'react';
import { useLocale } from '@/components/LocaleProvider';
import { CalendarIcon } from '@/components/ui/Icons';
import { ChevronDownIcon } from '@/components/admin/AdminIcons';
import { filterControl } from '@/components/admin/kit';
import type { TranslationKey } from '@/lib/i18n';
import type { Preset } from './types';

export const PRESETS: { id: Preset; label: TranslationKey }[] = [
  { id: 'today', label: 'dshToday' }, { id: 'yesterday', label: 'dshYesterday' }, { id: '7d', label: 'dsh7d' }, { id: '30d', label: 'dsh30d' },
  { id: 'month', label: 'dshMonth' }, { id: 'lastMonth', label: 'dshLastMonth' }, { id: 'year', label: 'dshYear' }, { id: 'custom', label: 'dshCustom' },
];

/** The period button of the dashboard: shows the chosen period and its dates, opens the list of presets (and the two dates for a custom one). */
export default function PeriodPicker({ preset, custom, range, onPreset, onCustom }: {
  preset: Preset;
  custom: { from: string; to: string };
  /** The dates the server resolved, "2026-11-07 ↔ 2026-12-06"; empty until the first answer. */
  range: string;
  onPreset: (p: Preset) => void;
  onCustom: (c: { from: string; to: string }) => void;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const label = PRESETS.find((p) => p.id === preset)?.label ?? 'dsh30d';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={t('dshPeriodLabel')}
        className="flex h-12 min-w-44 items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 text-start transition hover:border-brand-ink/40 focus-visible:outline-2 focus-visible:outline-brand-ink"
      >
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-sm font-extrabold text-brand-ink"><CalendarIcon width={16} height={16} className="shrink-0" />{t(label)}</span>
          {range ? <span className="mt-0.5 block text-[0.7rem] text-muted" dir="ltr" style={{ textAlign: 'start' }}>{range}</span> : null}
        </span>
        <ChevronDownIcon width={16} height={16} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div className="absolute start-0 top-14 z-30 w-64 rounded-xl border border-border bg-card p-1.5 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.35)]">
          <ul role="listbox" aria-label={t('dshPeriodLabel')}>
            {PRESETS.map((p) => (
              <li key={p.id} role="option" aria-selected={preset === p.id}>
                <button
                  type="button"
                  onClick={() => {
                    onPreset(p.id);
                    if (p.id !== 'custom') setOpen(false);
                  }}
                  className={`flex h-10 w-full items-center justify-between rounded-lg px-3 text-start text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-brand-ink ${preset === p.id ? 'bg-brand-lime/25 text-brand-ink' : 'text-brand-ink/80 hover:bg-brand-ink/5'}`}
                >
                  {t(p.label)}
                  {preset === p.id ? <span className="h-2 w-2 rounded-full bg-brand-lime-dark" aria-hidden="true" /> : null}
                </button>
              </li>
            ))}
          </ul>
          {preset === 'custom' ? (
            <div className="mt-1 space-y-2 border-t border-border p-2.5">
              <label className="block text-xs font-bold text-brand-ink">{t('rpFrom')}
                <input suppressHydrationWarning type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => onCustom({ ...custom, from: e.target.value })} className={`${filterControl} mt-1 w-full`} />
              </label>
              <label className="block text-xs font-bold text-brand-ink">{t('rpTo')}
                <input suppressHydrationWarning type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => onCustom({ ...custom, to: e.target.value })} className={`${filterControl} mt-1 w-full`} />
              </label>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
