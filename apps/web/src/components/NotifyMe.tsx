'use client';
import { useEffect, useState } from 'react';
import { apiPost } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import { Button } from '@/components/ui/Button';
import { CheckIcon } from '@/components/ui/Icons';

const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ASKED_KEY = 'stockAlerts';
const CONTACT_KEY = 'alertContact';

const field =
  'mt-1.5 h-11 w-full rounded-xl border border-border bg-card px-3 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40 aria-[invalid=true]:border-red-600';

function readAsked(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(ASKED_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function readContact(): { name: string; phone: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(CONTACT_KEY) || localStorage.getItem('checkoutContact') || 'null') as { name?: string; guestName?: string; phone?: string; guestPhone?: string } | null;
    return { name: saved?.name ?? saved?.guestName ?? '', phone: saved?.phone ?? saved?.guestPhone ?? '' };
  } catch {
    return { name: '', phone: '' };
  }
}

/**
 * "Notify me when available" for a part that is out of stock. It opens a small form (name, phone, optional email),
 * posts to POST /wholesale/stock-alerts and remembers in this browser that the part was asked about, so a return visit
 * shows the confirmation instead of the form. The team calls the shopper: nothing is sent automatically.
 */
export default function NotifyMe({ productId }: { productId: string }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const [done, setDone] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');

  // Browser storage is not readable while rendering on the server, so the saved state is read after mount.
  useEffect(() => {
    const alreadyAsked = readAsked().includes(productId);
    const contact = readContact();
    Promise.resolve().then(() => {
      setAsked(alreadyAsked);
      setForm((f) => ({ ...f, name: f.name || contact.name, phone: f.phone || contact.phone }));
    });
  }, [productId]);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((er) => Object.fromEntries(Object.entries(er).filter(([k]) => k !== key)));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const next: Record<string, string> = {};
    if (form.name.trim().length < 2) next.name = t('prRequired');
    if (!PHONE_RE.test(form.phone.trim())) next.phone = t('prPhoneInvalid');
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) next.email = t('wzEmailInvalid');
    setErrors(next);
    setProblem('');
    const first = Object.keys(next)[0];
    if (first) {
      document.getElementById(`na-${first}`)?.focus();
      return;
    }
    setSending(true);
    try {
      await apiPost('/wholesale/stock-alerts', {
        productId,
        fullName: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
      });
      try {
        localStorage.setItem(ASKED_KEY, JSON.stringify([...new Set([...readAsked(), productId])].slice(-100)));
        localStorage.setItem(CONTACT_KEY, JSON.stringify({ name: form.name.trim(), phone: form.phone.trim() }));
      } catch {
        // Storage can be blocked; the request itself already went through.
      }
      setDone(true);
      setOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setProblem(/"statusCode":429/.test(message) ? t('naTooMany') : /"statusCode":409/.test(message) ? t('naInStock') : t('naError'));
    } finally {
      setSending(false);
    }
  };

  if (done || asked) {
    return (
      <p role="status" className="mt-3 flex items-start gap-2 rounded-xl bg-brand-lime/25 px-4 py-3 text-sm font-semibold text-brand-ink">
        <CheckIcon width={18} height={18} strokeWidth={2.5} className="mt-0.5 shrink-0" />
        <span>{done ? <><span className="block font-extrabold">{t('naDoneTitle')}</span>{t('naDoneDesc')}</> : t('naAlready')}</span>
      </p>
    );
  }

  if (!open) {
    return (
      <Button type="button" variant="outline" className="mt-3 w-full py-3" onClick={() => setOpen(true)}>
        {t('naButton')}
      </Button>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="mt-3 space-y-3 rounded-2xl border border-border bg-card p-4" aria-labelledby={`na-title-${productId}`}>
      <div>
        <h3 id={`na-title-${productId}`} className="text-base font-extrabold text-brand-ink">{t('naTitle')}</h3>
        <p className="mt-1 text-sm text-muted">{t('naHint')}</p>
      </div>
      <div>
        <label htmlFor="na-name" className="text-sm font-bold text-brand-ink">{t('naName')}</label>
        <input id="na-name" className={field} value={form.name} onChange={set('name')} maxLength={80} autoComplete="name" autoFocus aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'na-name-err' : undefined} />
        {errors.name ? <p id="na-name-err" className="mt-1 text-sm font-semibold text-red-700">{errors.name}</p> : null}
      </div>
      <div>
        <label htmlFor="na-phone" className="text-sm font-bold text-brand-ink">{t('naPhone')}</label>
        <input id="na-phone" type="tel" dir="ltr" className={`${field} text-start`} value={form.phone} onChange={set('phone')} maxLength={20} autoComplete="tel" aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'na-phone-err' : undefined} />
        {errors.phone ? <p id="na-phone-err" className="mt-1 text-sm font-semibold text-red-700">{errors.phone}</p> : null}
      </div>
      <div>
        <label htmlFor="na-email" className="text-sm font-bold text-brand-ink">{t('naEmail')}</label>
        <input id="na-email" type="email" dir="ltr" className={`${field} text-start`} value={form.email} onChange={set('email')} maxLength={120} autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'na-email-err' : undefined} />
        {errors.email ? <p id="na-email-err" className="mt-1 text-sm font-semibold text-red-700">{errors.email}</p> : null}
      </div>
      {problem ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{problem}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" className="flex-1 py-3" disabled={sending} aria-busy={sending}>{sending ? t('naSending') : t('naSubmit')}</Button>
        <Button type="button" variant="ghost" className="py-3" onClick={() => { setOpen(false); setProblem(''); }}>{t('naCancel')}</Button>
      </div>
    </form>
  );
}
