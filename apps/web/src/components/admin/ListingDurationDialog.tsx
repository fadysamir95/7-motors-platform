'use client';
import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useLocale } from '@/components/LocaleProvider';

export const LISTING_DURATIONS = [30, 60, 90] as const;

/** Asks for how many days a listing stays public (30, 60 or 90). Mount it only while it is open. */
export default function ListingDurationDialog({ title, confirmLabel, busy, onConfirm, onClose }: { title: string; confirmLabel: string; busy: boolean; onConfirm: (days: number) => void; onClose: () => void }) {
  const { t } = useLocale();
  const [days, setDays] = useState<number>(30);
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(days); }} className="space-y-5 px-6 py-5">
        <fieldset>
          <legend className="text-sm font-bold text-brand-ink">{t('admDurationTitle')}</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {LISTING_DURATIONS.map((d) => (
              <label key={d} className={`inline-flex h-11 cursor-pointer items-center rounded-xl border px-5 text-sm font-bold transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink ${days === d ? 'border-brand-ink bg-brand-ink text-brand-bone' : 'border-border bg-card text-brand-ink hover:bg-brand-ink/5'}`}>
                <input type="radio" name="duration" value={d} checked={days === d} onChange={() => setDays(d)} className="sr-only" />
                {t('admDays').replace('{n}', String(d))}
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted">{t('admDurationHint')}</p>
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('ordBack')}</Button>
          <Button type="submit" disabled={busy}>{busy ? t('ordWorking') : confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
