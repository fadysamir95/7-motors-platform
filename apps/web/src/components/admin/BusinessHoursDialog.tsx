'use client';
import { useEffect, useState } from 'react';
import { api, apiGet } from '@/lib/api';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';

type Day = { dayOfWeek: number; isClosed: boolean; openTime: string; closeTime: string };

const HOURS = Array.from({ length: 11 }, (_, i) => `${String(8 + i).padStart(2, '0')}:00`); // 08:00 ... 18:00
// The Egyptian week starts on Saturday.
const ORDER = [6, 0, 1, 2, 3, 4, 5];

const select = 'h-10 rounded-lg border border-border bg-card px-2 text-sm font-semibold text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40 disabled:opacity-40';

/**
 * The workshop's weekly opening hours. Appointments are hourly, so times are whole hours from 08:00 to 18:00.
 * Mount it only while it should be open.
 */
export default function BusinessHoursDialog({ onClose }: { onClose: () => void }) {
  const { t, locale } = useLocale();
  const [initial, setInitial] = useState<Day[] | null>(null);
  const [days, setDays] = useState<Day[]>([]);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet<Day[]>('/bookings/business-hours')
      .then((rows) => {
        if (!alive) return;
        setInitial(rows);
        setDays(rows);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const dayName = (d: number) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 7 + d)));
  const change = (d: number, patch: Partial<Day>) => setDays((rows) => rows.map((r) => (r.dayOfWeek === d ? { ...r, ...patch } : r)));
  const invalid = days.some((d) => !d.isClosed && d.openTime >= d.closeTime);
  const changed = days.filter((d) => {
    const before = initial?.find((r) => r.dayOfWeek === d.dayOfWeek);
    return before && (before.isClosed !== d.isClosed || before.openTime !== d.openTime || before.closeTime !== d.closeTime);
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || invalid || changed.length === 0) return;
    setSaving(true);
    try {
      await Promise.all(
        changed.map((d) => api(`/bookings/business-hours/${d.dayOfWeek}`, { method: 'PUT', body: JSON.stringify({ isClosed: d.isClosed, openTime: d.openTime, closeTime: d.closeTime }) })),
      );
      showToast({ message: t('admHoursSaved') });
      onClose();
    } catch {
      showToast({ message: t('admHoursFailed'), tone: 'error' });
      setSaving(false);
    }
  };

  return (
    <Modal title={t('admHoursTitle')} onClose={onClose}>
      <form onSubmit={save} noValidate className="px-6 py-5">
        <p className="text-sm text-muted">{t('admHoursSub')}</p>
        {failed ? (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{t('admHoursLoadFailed')}</p>
        ) : !initial ? (
          <div className="mt-6 grid place-items-center"><CarLoader size="xs" tone="ink" /></div>
        ) : (
          <>
            <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
              {ORDER.map((d) => {
                const row = days.find((r) => r.dayOfWeek === d);
                if (!row) return null;
                const bad = !row.isClosed && row.openTime >= row.closeTime;
                return (
                  <li key={d} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                    <span className="min-w-24 flex-1 font-bold text-brand-ink">{dayName(d)}</span>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-bold text-brand-ink">
                      <span className="relative inline-flex">
                        <input suppressHydrationWarning type="checkbox" role="switch" aria-label={`${dayName(d)}: ${t('admHoursOpen')}`} checked={!row.isClosed} onChange={(e) => change(d, { isClosed: !e.target.checked })} className="peer sr-only" />
                        <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-brand-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink" />
                        <span aria-hidden="true" className="absolute start-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5 peer-checked:bg-brand-lime" />
                      </span>
                      <span className="w-12">{row.isClosed ? t('admHoursClosed') : t('admHoursOpen')}</span>
                    </label>
                    <span className="inline-flex items-center gap-2 text-sm text-muted">
                      <select suppressHydrationWarning aria-label={`${dayName(d)}: ${t('admHoursFrom')}`} disabled={row.isClosed} value={row.openTime} onChange={(e) => change(d, { openTime: e.target.value })} className={select} dir="ltr">
                        {HOURS.slice(0, -1).map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                      –
                      <select suppressHydrationWarning aria-label={`${dayName(d)}: ${t('admHoursTo')}`} disabled={row.isClosed} value={row.closeTime} onChange={(e) => change(d, { closeTime: e.target.value })} className={select} dir="ltr">
                        {HOURS.slice(1).map((h) => <option key={h} value={h}>{h}</option>)}
                      </select>
                    </span>
                    {bad ? <p role="alert" className="w-full text-sm font-semibold text-red-700">{t('admHoursInvalid')}</p> : null}
                  </li>
                );
              })}
            </ul>
            <button
              type="submit"
              disabled={saving || invalid || changed.length === 0}
              className="mt-5 inline-flex h-12 w-full items-center justify-center rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60"
            >
              {saving ? t('apSaving') : t('admSave')}
            </button>
          </>
        )}
      </form>
    </Modal>
  );
}
