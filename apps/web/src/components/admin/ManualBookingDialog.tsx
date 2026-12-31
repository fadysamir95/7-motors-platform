'use client';
import { useEffect, useState } from 'react';
import { apiGet, apiPost } from '@/lib/api';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { BookingDetails } from '@/components/admin/BookingDetailsDialog';

type Model = { id: string; name: string };
type Service = { id: string; slug: string; translations?: { locale: string; name: string }[] };

const field = 'mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3.5 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';
const label = 'text-sm font-bold text-brand-ink';

/** Today and the hour now in the workshop's timezone, as the date and time inputs want them. */
function cairoNow() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}

/** Staff record a visit themselves: no online slot is needed. Mount only while open. */
export default function ManualBookingDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (b: BookingDetails) => void }) {
  const { t, locale } = useLocale();
  const [form, setForm] = useState(() => ({ fullName: '', phone: '', licenseNumber: '', modelId: '', vehicleYear: '', notes: '', ...cairoNow() }));
  const [done, setDone] = useState(true);
  const [services, setServices] = useState<string[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [types, setTypes] = useState<Service[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet<Model[]>('/vehicles?active=true').then((d) => alive && setModels(d)).catch(() => undefined);
    apiGet<Service[]>('/bookings/service-types').then((d) => alive && setTypes(d)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (form.fullName.trim().length < 2) return setError(t('mtErrName'));
    if (!/^[0-9+\-\s()]{8,20}$/.test(form.phone.trim())) return setError(t('prPhoneInvalid'));
    if (!form.date || !form.time) return setError(t('mtErrWhen'));
    if (done && form.date > cairoNow().date) return setError(t('mtErrFuture'));
    setError('');
    setBusy(true);
    try {
      const saved = await apiPost<BookingDetails>('/bookings/manual', {
        fullName: form.fullName.trim(),
        phone: form.phone.trim(),
        licenseNumber: form.licenseNumber.trim() || undefined,
        modelId: form.modelId || undefined,
        vehicleYear: form.vehicleYear ? Number(form.vehicleYear) : undefined,
        serviceTypeIds: services,
        date: form.date,
        startTime: form.time,
        done,
        notes: form.notes.trim() || undefined,
      });
      showToast({ message: t('mtSaved') });
      onSaved(saved);
    } catch {
      setError(t('mtSaveFailed'));
      setBusy(false);
    }
  };

  const input = (key: 'fullName' | 'phone' | 'licenseNumber' | 'vehicleYear' | 'date' | 'time', text: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`mb-${key}`} className={label}>{text}</label>
      <input id={`mb-${key}`} className={`${field} text-start`} value={form[key]} onChange={set(key)} {...props} />
    </div>
  );

  return (
    <Modal title={t('mtAddTitle')} size="lg" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4 px-6 py-5">
        <p className="text-sm text-muted">{t('mtAddHint')}</p>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{t('mtKind')}</legend>
          {[true, false].map((value) => (
            <label key={String(value)} className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-bold ${done === value ? 'border-brand-ink bg-brand-ink text-white' : 'border-border bg-card text-brand-ink'}`}>
              <input type="radio" name="mb-kind" className="sr-only" checked={done === value} onChange={() => setDone(value)} />
              {t(value ? 'mtKindDone' : 'mtKindPlanned')}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          {input('fullName', t('admCustomer'), { maxLength: 80 })}
          {input('phone', t('admPhone'), { type: 'tel', dir: 'ltr', maxLength: 20 })}
          {input('date', t('exDate'), { type: 'date', max: done ? cairoNow().date : undefined })}
          {input('time', t('exTime'), { type: 'time' })}
          <div>
            <label htmlFor="mb-model" className={label}>{t('admVehicle')}</label>
            <select id="mb-model" className={field} value={form.modelId} onChange={set('modelId')}>
              <option value="">—</option>
              {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
          {input('vehicleYear', t('mtYear'), { type: 'number', min: 1950, max: 2100, dir: 'ltr' })}
          {input('licenseNumber', t('bkwLicense'), { maxLength: 30 })}
        </div>
        {types.length ? (
          <fieldset>
            <legend className={label}>{t('admServices')}</legend>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
              {types.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
                  <input type="checkbox" checked={services.includes(s.id)} onChange={(e) => setServices((list) => (e.target.checked ? [...list, s.id] : list.filter((x) => x !== s.id)))} />
                  {s.slug === 'general-maintenance' ? t('bkOther') : s.translations?.find((x) => x.locale === locale)?.name ?? s.slug}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <div>
          <label htmlFor="mb-notes" className={label}>{t('admNotes')}</label>
          <textarea id="mb-notes" rows={2} maxLength={500} className={`${field} h-auto py-2.5`} value={form.notes} onChange={set('notes')} />
        </div>
        {error ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{error}</p> : null}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose}>{t('admCancel')}</Button>
          <Button type="submit" disabled={busy}>{t('mtSaveBtn')}</Button>
        </div>
      </form>
    </Modal>
  );
}
