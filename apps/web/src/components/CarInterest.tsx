'use client';
import { useEffect, useState } from 'react';
import { apiPost } from '@/lib/api';
import { useLocale } from '@/components/LocaleProvider';
import { Button } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { CheckIcon } from '@/components/ui/Icons';
import { listingUrl } from '@/lib/site-url';
import { businessWhatsApp, whatsappLink } from '@/lib/whatsapp';

const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ASKED_KEY = 'carInterests';
const CONTACT_KEY = 'alertContact';
const CHANGED = 'carinterest:changed';

function WhatsAppGlyph() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.6.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.1 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.900 11.900 0 0 0 4.600 4c1.700.7 2.400.8 3.200.7a2.700 2.700 0 0 0 1.800-1.300 2.200 2.200 0 0 0 .2-1.300c-.1-.1-.3-.2-.6-.3z" />
    </svg>
  );
}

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
 * "I am interested in this car". The button (on the listing card and on the listing page) opens a small form (name,
 * phone, optional email) that records the request with POST /wholesale/car-interest, so staff are alerted. With a business
 * WhatsApp number configured, WhatsApp then opens with the message already typed (car, price, link): the buyer just
 * presses send. The browser remembers which cars were asked about, so the button then opens WhatsApp directly (or, with
 * no number, turns into a confirmation). Mount it outside any link: it renders a button.
 */
export default function CarInterest({ listingId, carName, priceText, compact = false, className = '' }: { listingId: string; carName: string; priceText: string; compact?: boolean; className?: string }) {
  const { t } = useLocale();
  const whatsapp = businessWhatsApp();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');

  // Browser storage is not readable while rendering on the server, so the saved state is read after mount.
  useEffect(() => {
    const sync = () => {
      const now = readAsked().includes(listingId);
      Promise.resolve().then(() => setAsked(now));
    };
    sync();
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, [listingId]);

  const start = () => {
    const contact = readContact();
    setForm((f) => ({ ...f, name: f.name || contact.name, phone: f.phone || contact.phone }));
    setOpen(true);
  };

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((er) => Object.fromEntries(Object.entries(er).filter(([k]) => k !== key)));
  };

  const whatsappUrl = whatsapp
    ? whatsappLink(t('mkInquiryMsg').replace('{name}', carName).replace('{price}', priceText).replace('{url}', listingUrl(listingId)), whatsapp)
    : null;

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
      document.getElementById(`ci-${first}`)?.focus();
      return;
    }
    setSending(true);
    // The tab has to be opened now, during the click: after waiting for the API the browser would block it.
    const tab = whatsappUrl ? window.open('', '_blank') : null;
    if (tab) tab.opener = null;
    try {
      await apiPost('/wholesale/car-interest', {
        listingId,
        fullName: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
      });
      try {
        localStorage.setItem(ASKED_KEY, JSON.stringify([...new Set([...readAsked(), listingId])].slice(-100)));
        localStorage.setItem(CONTACT_KEY, JSON.stringify({ name: form.name.trim(), phone: form.phone.trim() }));
      } catch {
        // Storage can be blocked; the request itself already went through.
      }
      window.dispatchEvent(new Event(CHANGED));
      setAsked(true);
      setOpen(false);
      // A blocked tab is no loss: the button is now a WhatsApp link.
      if (tab && whatsappUrl) tab.location.href = whatsappUrl;
    } catch (err) {
      tab?.close();
      const message = err instanceof Error ? err.message : '';
      setProblem(/"statusCode":429/.test(message) ? t('naTooMany') : /"statusCode":409/.test(message) ? t('ciSold') : t('naError'));
    } finally {
      setSending(false);
    }
  };

  const linkClass = `inline-flex items-center justify-center gap-2 rounded-lg bg-brand-ink px-4 font-semibold text-brand-bone transition hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${compact ? 'h-11 w-full text-sm' : 'h-11 text-base'} ${className}`;

  if (asked && whatsappUrl) {
    return (
      <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
        <WhatsAppGlyph />{t('mkInterestedCta')}
      </a>
    );
  }

  if (asked) {
    return (
      <p role="status" className={`flex items-center justify-center gap-2 rounded-lg bg-brand-lime/25 px-3 text-center font-bold text-brand-ink ${compact ? 'h-11 text-sm' : 'min-h-11 py-2.5 text-base'} ${className}`}>
        <CheckIcon width={18} height={18} strokeWidth={2.5} className="shrink-0" />
        {t('ciDone')}
      </p>
    );
  }

  return (
    <>
      {whatsappUrl ? (
        <button type="button" className={linkClass} onClick={start}>
          <WhatsAppGlyph />{t('mkInterestedCta')}
        </button>
      ) : (
        <Button type="button" variant="outline" className={`${compact ? 'h-11 w-full px-3 py-0 text-sm' : 'py-3'} ${className}`} onClick={start}>
          {t('ciButton')}
        </Button>
      )}
      {open ? (
        <Modal title={t('ciTitle')} onClose={() => { setOpen(false); setProblem(''); }}>
          <form onSubmit={submit} noValidate className="space-y-3 p-6">
            <p className="text-sm font-bold text-brand-ink">{carName}</p>
            <p className="text-sm text-muted">{t(whatsappUrl ? 'ciHintWhatsApp' : 'ciHint')}</p>
            <div>
              <label htmlFor="ci-name" className="text-sm font-bold text-brand-ink">{t('naName')}</label>
              <input id="ci-name" className={field} value={form.name} onChange={set('name')} maxLength={80} autoComplete="name" autoFocus aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'ci-name-err' : undefined} />
              {errors.name ? <p id="ci-name-err" className="mt-1 text-sm font-semibold text-red-700">{errors.name}</p> : null}
            </div>
            <div>
              <label htmlFor="ci-phone" className="text-sm font-bold text-brand-ink">{t('naPhone')}</label>
              <input id="ci-phone" type="tel" dir="ltr" className={`${field} text-start`} value={form.phone} onChange={set('phone')} maxLength={20} autoComplete="tel" aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'ci-phone-err' : undefined} />
              {errors.phone ? <p id="ci-phone-err" className="mt-1 text-sm font-semibold text-red-700">{errors.phone}</p> : null}
            </div>
            <div>
              <label htmlFor="ci-email" className="text-sm font-bold text-brand-ink">{t('naEmail')}</label>
              <input id="ci-email" type="email" dir="ltr" className={`${field} text-start`} value={form.email} onChange={set('email')} maxLength={120} autoComplete="email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'ci-email-err' : undefined} />
              {errors.email ? <p id="ci-email-err" className="mt-1 text-sm font-semibold text-red-700">{errors.email}</p> : null}
            </div>
            {problem ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{problem}</p> : null}
            {/* Recording failed: the buyer can still reach the team. */}
            {problem && whatsappUrl ? <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="block text-center text-sm font-bold text-brand-ink underline underline-offset-4">{t('ciDirect')}</a> : null}
            <Button type="submit" className="w-full py-3" disabled={sending} aria-busy={sending}>{sending ? t('naSending') : t(whatsappUrl ? 'ciSubmitWhatsApp' : 'ciSubmit')}</Button>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
