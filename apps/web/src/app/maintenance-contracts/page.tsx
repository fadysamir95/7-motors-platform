'use client';
import { useState } from 'react';
import { apiPost } from '@/lib/api';
import { normalizeEgyptMobile } from '@/lib/phone';
import { useLocale } from '@/components/LocaleProvider';
import { CheckIcon } from '@/components/ui/Icons';

const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;

const field =
  'mt-1.5 h-12 w-full rounded-xl border border-border bg-card px-4 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40 aria-[invalid=true]:border-red-600';
const label = 'text-sm font-bold text-brand-ink';
const errorText = 'mt-1 text-sm font-semibold text-red-700';

const BLANK = { companyName: '', contactPerson: '', phone: '', whatsapp: '', carsCount: '' };
type Key = keyof typeof BLANK;

export default function MaintenanceContractsPage() {
  const { t } = useLocale();
  const [form, setForm] = useState(BLANK);
  const [sameAsPhone, setSameAsPhone] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [reference, setReference] = useState('');
  const whatsapp = sameAsPhone ? form.phone : form.whatsapp;

  const set = (key: Key) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const next: Partial<Record<Key, string>> = {};
    if (form.companyName.trim().length < 2) next.companyName = t('prRequired');
    if (form.contactPerson.trim().length < 2) next.contactPerson = t('prRequired');
    if (!PHONE_RE.test(form.phone.trim())) next.phone = t('prPhoneInvalid');
    // The confirmation goes to this number on WhatsApp, so it has to be a mobile.
    if (!normalizeEgyptMobile(whatsapp)) next.whatsapp = t('mcWhatsappInvalid');
    const cars = Number(form.carsCount);
    if (!Number.isInteger(cars) || cars < 1 || cars > 10_000) next.carsCount = t('mcCarsInvalid');
    setErrors(next);
    setProblem('');
    const first = Object.keys(next)[0];
    if (first) {
      document.getElementById(`mc-${first}`)?.focus();
      return;
    }
    setSending(true);
    try {
      const res = await apiPost<{ id: string }>('/wholesale/maintenance-contracts', {
        companyName: form.companyName.trim(),
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        whatsapp: normalizeEgyptMobile(whatsapp),
        carsCount: cars,
      });
      setReference(String(res.id).slice(0, 8).toUpperCase());
      window.scrollTo({ top: 0 });
    } catch (err) {
      setProblem(err instanceof Error && /"statusCode":429/.test(err.message) ? t('wzTooMany') : t('wzError'));
    } finally {
      setSending(false);
    }
  };

  const input = (key: Key, text: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div>
      <label htmlFor={`mc-${key}`} className={label}>{text}</label>
      <input id={`mc-${key}`} className={`${field} text-start`} value={form[key]} onChange={set(key)} aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `mc-${key}-err` : undefined} {...props} />
      {errors[key] ? <p id={`mc-${key}-err`} className={errorText}>{errors[key]}</p> : null}
    </div>
  );

  if (reference) {
    return (
      <div className="container-xl py-10 md:py-14">
        <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-8 text-center shadow-sm" role="status">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-lime text-brand-ink">
            <CheckIcon width={26} height={26} strokeWidth={2.5} />
          </div>
          <h1 className="mt-4 font-display text-2xl font-extrabold text-brand-ink md:text-3xl">{t('mcOkTitle')}</h1>
          <p className="mt-2 text-muted">{t('mcOkDesc')}</p>
          <p className="mt-4 text-sm text-muted">{t('prRef')} <span className="font-mono font-bold text-brand-ink" dir="ltr">{reference}</span></p>
        </div>
      </div>
    );
  }

  return (
    <div className="container-xl py-10 md:py-14">
      <div className="mx-auto max-w-2xl">
        <h1 className="font-display text-3xl font-extrabold text-brand-ink md:text-4xl">{t('navContracts')}</h1>
        <p className="mt-2 text-muted">{t('mcSub')}</p>
        <form onSubmit={submit} noValidate className="mt-8 space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            {input('companyName', t('mcCompany'), { maxLength: 120, autoComplete: 'organization' })}
            {input('contactPerson', t('mcPerson'), { maxLength: 80, autoComplete: 'name' })}
            {input('phone', t('mcPhone'), { type: 'tel', dir: 'ltr', maxLength: 20, autoComplete: 'tel' })}
            <div>
              {input('whatsapp', t('mcWhatsapp'), { type: 'tel', dir: 'ltr', maxLength: 20, disabled: sameAsPhone, value: whatsapp })}
              <label className="mt-2 flex items-center gap-2 text-sm font-semibold text-brand-ink">
                <input type="checkbox" checked={sameAsPhone} onChange={(e) => { setSameAsPhone(e.target.checked); setErrors((er) => ({ ...er, whatsapp: undefined })); }} />
                {t('mcSameAsPhone')}
              </label>
            </div>
            {input('carsCount', t('mcCars'), { type: 'number', min: 1, max: 10000, dir: 'ltr', inputMode: 'numeric' })}
          </div>
          {problem ? <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}
          <button type="submit" disabled={sending} className="h-12 w-full rounded-lg bg-brand-ink font-semibold text-brand-bone transition hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-60">
            {sending ? t('loadingLabel') : t('mcSend')}
          </button>
        </form>
      </div>
    </div>
  );
}
