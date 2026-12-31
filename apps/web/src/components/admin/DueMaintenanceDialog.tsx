'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiGet, apiPost } from '@/lib/api';
import { maintenanceDueMessage } from '@/lib/booking-messages';
import { formatDateTime } from '@/lib/format';
import { whatsappNumber } from '@/lib/order-messages';
import { bookingPageUrl } from '@/lib/site-url';
import { showToast } from '@/lib/toast';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import CarLoader from '@/components/ui/CarLoader';
import { filterControl } from '@/components/admin/kit';

type Due = {
  id: string;
  fullName: string;
  phone: string;
  date: string;
  vehicleYear: number | null;
  model: string | null;
  services: { slug: string; translations?: { locale: string; name: string }[] }[];
  remindedAt: string | null;
  remindedBy: string | null;
};
type Result = { months: number; total: number; items: Due[] };

const MONTHS = [3, 4, 6, 9, 12];

/**
 * Customers whose last visit is some months old and who have nothing booked, each with a button that opens WhatsApp with
 * the message typed. Opening it is recorded once; nothing is sent by the site. Mount it only while open.
 */
export default function DueMaintenanceDialog({ onClose }: { onClose: () => void }) {
  const { t, locale } = useLocale();
  const [months, setMonths] = useState(6);
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);

  const fetchItems = useCallback(
    () =>
      apiGet<Result>(`/bookings/due-maintenance?months=${months}`)
        .then((d) => {
          setResult(d);
          setFailed(false);
        })
        .catch(() => setFailed(true)),
    [months],
  );

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const data = result?.months === months ? result : null;
  const serviceName = (s: Due['services'][number]) => s.translations?.find((x) => x.locale === locale)?.name ?? s.translations?.[0]?.name ?? s.slug;
  // The catch-all "other" service says nothing to the customer, so the message leaves it out.
  const arabicServices = (v: Due) =>
    v.services.filter((s) => s.slug !== 'general-maintenance').map((s) => s.translations?.find((x) => x.locale === 'ar')?.name ?? '');

  const mark = (v: Due) => {
    if (v.remindedAt) return;
    apiPost(`/bookings/${v.id}/maintenance-reminded`)
      .then(() => fetchItems())
      .catch(() => {
        showToast({ message: t('bkrMarkFailed'), tone: 'error' });
        void fetchItems();
      });
  };

  return (
    <Modal title={t('mdTitle')} size="lg" onClose={onClose}>
      <div className="space-y-4 px-6 py-5">
        <p className="text-sm text-muted">{t('mdSub')}</p>
        <label className="flex flex-wrap items-center gap-2 text-sm font-bold text-brand-ink">
          {t('mdAfter')}
          <select value={months} onChange={(e) => setMonths(Number(e.target.value))} className={filterControl}>
            {MONTHS.map((n) => <option key={n} value={n}>{t('mdMonths').replace('{n}', String(n))}</option>)}
          </select>
        </label>
        {failed ? (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
            {t('mdFailed')} <button type="button" onClick={() => void fetchItems()} className="underline">{t('bkwRetry')}</button>
          </p>
        ) : !data ? (
          <div className="grid place-items-center py-10"><CarLoader size="md" /></div>
        ) : data.items.length === 0 ? (
          <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm font-semibold text-muted">{t('mdEmpty')}</p>
        ) : (
          <>
            {data.total > data.items.length ? <p className="text-xs font-semibold text-muted">{t('mdShown').replace('{n}', String(data.items.length)).replace('{total}', String(data.total))}</p> : null}
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {data.items.map((v) => {
                const number = whatsappNumber(v.phone);
                return (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-bold text-brand-ink"><bdi>{v.fullName}</bdi></p>
                      <p className="text-xs text-muted">{[[v.model, v.vehicleYear].filter(Boolean).join(' '), v.services.map(serviceName).join('، ')].filter(Boolean).join(' · ')}</p>
                      <p className="text-xs text-muted">{t('mdLast')}: {new Date(v.date).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}</p>
                      <p className="text-xs text-muted" dir="ltr" style={{ textAlign: 'start' }}>{v.phone}</p>
                      {v.remindedAt ? <p className="mt-1 text-xs font-semibold text-green-700">{t('bkrDone').replace('{who}', v.remindedBy ?? '—').replace('{when}', formatDateTime(v.remindedAt, locale))}</p> : null}
                    </div>
                    {number ? (
                      <a
                        href={whatsappLink(maintenanceDueMessage(v, { services: arabicServices(v), bookingUrl: bookingPageUrl() }), number)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => mark(v)}
                        className={`inline-flex h-10 shrink-0 items-center rounded-lg px-4 text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${v.remindedAt ? 'border border-border text-brand-ink hover:bg-brand-ink/5' : 'bg-brand-ink text-brand-bone hover:bg-brand-ink/90'}`}
                      >
                        {v.remindedAt ? t('bkrAgain') : t('bkrRemind')}
                      </a>
                    ) : (
                      <span className="shrink-0 text-xs font-semibold text-amber-700">{t('bkrBadPhone')}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}
