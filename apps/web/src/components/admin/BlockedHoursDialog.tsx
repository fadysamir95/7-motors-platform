'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, apiDelete, apiGet, apiPost } from '@/lib/api';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import CarLoader from '@/components/ui/CarLoader';

type Block = { date: string; from: string; to: string; reason: string | null; slots: number };
type Conflict = { id: string; bookingRef: string; startTime: string; fullName: string };

const HOURS = Array.from({ length: 12 }, (_, i) => `${String(8 + i).padStart(2, '0')}:00`); // 08:00 ... 19:00
const field = 'h-11 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

/** Today's date (YYYY-MM-DD) in the workshop's timezone, used as the earliest date to block. */
const todayCairo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/**
 * Closing a day, or some hours of it, for new appointments, and opening it again. Bookings that already sit in the time
 * are listed first and only blocked over when the staff member confirms (they are not cancelled). Mount it only while open.
 */
export default function BlockedHoursDialog({ onClose }: { onClose: () => void }) {
  const { t, locale } = useLocale();
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [date, setDate] = useState(todayCairo);
  const [wholeDay, setWholeDay] = useState(true);
  const [from, setFrom] = useState('12:00');
  const [to, setTo] = useState('14:00');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setFailed(false);
    apiGet<{ items: Block[] }>('/bookings/blocks')
      .then((d) => setBlocks(d.items))
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    let alive = true;
    apiGet<{ items: Block[] }>('/bookings/blocks')
      .then((d) => alive && setBlocks(d.items))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const day = (iso: string) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
  const rangeBad = !wholeDay && from >= to;

  const submit = async (confirm: boolean) => {
    if (busy || rangeBad || !date) return;
    setBusy(true);
    setError('');
    try {
      const res = await apiPost<{ blocked: number }>('/bookings/blocks', { date, ...(wholeDay ? {} : { from, to }), ...(reason.trim() ? { reason: reason.trim() } : {}), ...(confirm ? { confirm: true } : {}) });
      showToast({ message: res.blocked > 0 ? t('admBlockDone') : t('admBlockAlready') });
      setConflicts(null);
      setReason('');
      load();
    } catch (e) {
      let body: { code?: string; bookings?: Conflict[] } = {};
      if (e instanceof ApiError) {
        try {
          body = JSON.parse(e.message);
        } catch {
          // not JSON: a plain message
        }
      }
      if (e instanceof ApiError && e.status === 409 && body.code === 'HAS_BOOKINGS') setConflicts(body.bookings ?? []);
      else setError(e instanceof ApiError && e.status === 400 ? t('admBlockInvalid') : t('admBlockFailed'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (b: Block) => {
    if (busy) return;
    setBusy(true);
    try {
      await apiDelete(`/bookings/blocks?date=${b.date}&from=${b.from}&to=${b.to}`);
      showToast({ message: t('admUnblockDone') });
      load();
    } catch {
      showToast({ message: t('admBlockFailed'), tone: 'error' });
      load();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('admBlockTitle')} size="lg" onClose={onClose}>
      <div className="space-y-6 px-6 py-5">
        <form onSubmit={(e) => { e.preventDefault(); void submit(false); }} noValidate className="space-y-4">
          <p className="text-sm text-muted">{t('admBlockSub')}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="blk-date" className="text-sm font-bold text-brand-ink">{t('admBlockDate')}</label>
              <input id="blk-date" type="date" min={todayCairo()} value={date} onChange={(e) => { setDate(e.target.value); setConflicts(null); }} className={`${field} mt-1.5 w-full`} dir="ltr" />
            </div>
            <fieldset>
              <legend className="text-sm font-bold text-brand-ink">{t('admBlockWhat')}</legend>
              <div className="mt-1.5 flex gap-2">
                {[[true, 'admBlockWholeDay'], [false, 'admBlockHours']].map(([v, k]) => (
                  <label key={String(v)} className={`inline-flex h-11 cursor-pointer items-center rounded-xl border px-4 text-sm font-bold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink ${wholeDay === v ? 'border-brand-ink bg-brand-ink text-brand-bone' : 'border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`}>
                    <input type="radio" name="blk-what" checked={wholeDay === v} onChange={() => { setWholeDay(Boolean(v)); setConflicts(null); }} className="sr-only" />
                    {t(k as 'admBlockWholeDay')}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          {!wholeDay ? (
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label htmlFor="blk-from" className="text-sm font-bold text-brand-ink">{t('admBlockFrom')}</label>
                <select id="blk-from" value={from} onChange={(e) => { setFrom(e.target.value); setConflicts(null); }} className={`${field} mt-1.5 block`} dir="ltr">{HOURS.slice(0, -1).map((h) => <option key={h}>{h}</option>)}</select>
              </div>
              <div>
                <label htmlFor="blk-to" className="text-sm font-bold text-brand-ink">{t('admBlockTo')}</label>
                <select id="blk-to" value={to} onChange={(e) => { setTo(e.target.value); setConflicts(null); }} className={`${field} mt-1.5 block`} dir="ltr">{HOURS.slice(1).map((h) => <option key={h}>{h}</option>)}</select>
              </div>
              {rangeBad ? <p role="alert" className="pb-2 text-sm font-semibold text-red-700">{t('admBlockRangeBad')}</p> : null}
            </div>
          ) : null}
          <div>
            <label htmlFor="blk-reason" className="text-sm font-bold text-brand-ink">{t('admBlockReason')}</label>
            <input id="blk-reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('admBlockReasonPh')} className={`${field} mt-1.5 w-full`} />
          </div>

          {conflicts ? (
            <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-4">
              <p className="text-sm font-bold text-amber-900">{t('admBlockConflict').replace('{n}', String(conflicts.length))}</p>
              <ul className="mt-2 space-y-1 text-sm text-amber-900">
                {conflicts.map((c) => (
                  <li key={c.id} className="flex flex-wrap gap-x-3"><span dir="ltr" className="font-bold">{c.startTime}</span><span>{c.fullName}</span><span dir="ltr" className="text-amber-800">{c.bookingRef}</span></li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-amber-900">{t('admBlockConflictNote')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setConflicts(null)} disabled={busy}>{t('ordBack')}</Button>
                <Button type="button" onClick={() => void submit(true)} disabled={busy}>{t('admBlockAnyway')}</Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={busy || rangeBad || !date}>{busy ? t('ordWorking') : t('admBlockBtn')}</Button>
              {error ? <p role="alert" className="text-sm font-semibold text-red-700">{error}</p> : null}
            </div>
          )}
        </form>

        <section aria-labelledby="blk-list">
          <h3 id="blk-list" className="text-sm font-bold text-brand-ink">{t('admBlockList')}</h3>
          {failed ? (
            <p role="alert" className="mt-2 rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{t('admBlockFailed')} <button type="button" onClick={load} className="underline">{t('bkwRetry')}</button></p>
          ) : !blocks ? (
            <div className="mt-4 grid place-items-center"><CarLoader size="xs" tone="ink" /></div>
          ) : blocks.length === 0 ? (
            <p className="mt-2 text-sm text-muted">{t('admBlockNone')}</p>
          ) : (
            <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
              {blocks.map((b) => (
                <li key={`${b.date}-${b.from}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-brand-ink">{day(b.date)}</p>
                    <p className="text-sm text-muted"><span dir="ltr">{b.from} – {b.to}</span>{b.reason ? ` · ${b.reason}` : ''}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => void remove(b)} disabled={busy}>{t('admUnblock')}</Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}
