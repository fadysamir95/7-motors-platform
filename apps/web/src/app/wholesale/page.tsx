'use client';
import { useEffect, useRef, useState } from 'react';
import { apiGet, apiPost } from '@/lib/api';
import { newId } from '@/lib/uuid';
import { useLocale } from '@/components/LocaleProvider';
import CarLoader from '@/components/ui/CarLoader';
import { BoxIcon, CheckIcon, CloseIcon, ListIcon, TruckIcon } from '@/components/ui/Icons';

const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ITEMS = 50;
const MAX_QTY = 100_000;

const field =
  'mt-1.5 h-12 w-full rounded-xl border border-border bg-card px-4 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40 aria-[invalid=true]:border-red-600';
const label = 'text-sm font-bold text-brand-ink';
const errorText = 'mt-1 text-sm font-semibold text-red-700';

type Model = { id: string; name: string };
type Item = { uid: string; productName: string; partCode: string; modelId: string; quantity: string };
type Form = { businessName: string; contactPerson: string; phone: string; whatsapp: string; email: string; city: string; address: string; businessType: string; notes: string };

/** The first line has a fixed id: a random one would differ between the server HTML and the first client render (hydration error). Lines added later are created in the browser only. */
const blankItem = (uid: string = newId()): Item => ({ uid, productName: '', partCode: '', modelId: '', quantity: '1' });
const BLANK: Form = { businessName: '', contactPerson: '', phone: '', whatsapp: '', email: '', city: '', address: '', businessType: '', notes: '' };

/** Business types offered in the list (stored as the label the shopper saw, which is what the sales team reads). */
const TYPES = ['wzTypeWorkshop', 'wzTypeShop', 'wzTypeFleet', 'wzTypeDealer', 'wzTypeOther'] as const;

export default function WholesalePage() {
  const { t } = useLocale();
  const [form, setForm] = useState<Form>(BLANK);
  const [items, setItems] = useState<Item[]>(() => [blankItem('first')]);
  const [models, setModels] = useState<Model[]>([]);
  const [sameAsPhone, setSameAsPhone] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<{ reference: string; count: number } | null>(null);
  const lastAdded = useRef<string | null>(null);

  // The vehicle list only narrows a line down; without it the form still works.
  useEffect(() => {
    let alive = true;
    apiGet<Model[]>('/vehicles?active=true')
      .then((list) => alive && setModels(Array.isArray(list) ? list.map((m) => ({ id: m.id, name: m.name })) : []))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // A line that was just added gets the keyboard focus.
  useEffect(() => {
    if (lastAdded.current) {
      document.getElementById(`ws-item-${lastAdded.current}`)?.focus();
      lastAdded.current = null;
    }
  }, [items.length]);

  const clear = (key: string) => setErrors((er) => (key in er ? Object.fromEntries(Object.entries(er).filter(([k]) => k !== key)) : er));

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    clear(key);
    if (key === 'phone') clear('whatsapp');
  };

  const setItem = (uid: string, key: keyof Omit<Item, 'uid'>, value: string) => {
    setItems((list) => list.map((i) => (i.uid === uid ? { ...i, [key]: value } : i)));
    clear(`item-${uid}`);
    clear(`qty-${uid}`);
  };

  const addItem = () => {
    if (items.length >= MAX_ITEMS) return;
    const next = blankItem();
    lastAdded.current = next.uid;
    setItems((list) => [...list, next]);
  };

  const removeItem = (uid: string) => setItems((list) => (list.length > 1 ? list.filter((i) => i.uid !== uid) : list));

  const whatsappValue = sameAsPhone ? form.phone : form.whatsapp;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const next: Record<string, string> = {};
    if (form.businessName.trim().length < 2) next.businessName = t('prRequired');
    if (form.contactPerson.trim().length < 2) next.contactPerson = t('prRequired');
    if (!PHONE_RE.test(form.phone.trim())) next.phone = t('prPhoneInvalid');
    if (whatsappValue.trim() && !PHONE_RE.test(whatsappValue.trim())) next.whatsapp = t('prPhoneInvalid');
    if (form.address.trim().length < 5) next.address = t('prRequired');
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) next.email = t('wzEmailInvalid');
    for (const i of items) {
      if (!i.productName.trim() && !i.partCode.trim()) next[`item-${i.uid}`] = t('wzItemNeed');
      const q = Number(i.quantity);
      if (!Number.isInteger(q) || q < 1 || q > MAX_QTY) next[`qty-${i.uid}`] = t('wzQtyInvalid');
    }
    setErrors(next);
    setProblem('');
    const first = Object.keys(next)[0];
    if (first) {
      const id = first === 'businessName' ? 'ws-business' : first === 'contactPerson' ? 'ws-contact' : `ws-${first}`;
      document.getElementById(id)?.focus();
      return;
    }

    setSending(true);
    try {
      const body = {
        businessName: form.businessName.trim(),
        contactPerson: form.contactPerson.trim(),
        phone: form.phone.trim(),
        whatsapp: whatsappValue.trim(),
        email: form.email.trim(),
        city: form.city.trim(),
        address: form.address.trim(),
        businessType: form.businessType,
        notes: form.notes.trim(),
        items: items.map((i) => ({
          productName: i.productName.trim(),
          partCode: i.partCode.trim(),
          modelId: i.modelId,
          quantity: Number(i.quantity),
        })),
      };
      const res = await apiPost<{ id: string }>('/wholesale/requests', body);
      setDone({ reference: String(res.id).slice(0, 8).toUpperCase(), count: items.length });
      window.scrollTo({ top: 0 });
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setProblem(/"statusCode":429/.test(message) ? t('wzTooMany') : t('wzError'));
    } finally {
      setSending(false);
    }
  };

  const reset = () => {
    setForm(BLANK);
    setItems([blankItem()]);
    setSameAsPhone(false);
    setErrors({});
    setProblem('');
    setDone(null);
  };

  const benefits = [
    { icon: <ListIcon width={20} height={20} />, text: t('wzBen1') },
    { icon: <BoxIcon width={20} height={20} />, text: t('wzBen2') },
    { icon: <TruckIcon width={20} height={20} />, text: t('wzBen3') },
  ];

  if (done) {
    return (
      <div className="container-xl py-10 md:py-14">
        <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-8 text-center shadow-sm" role="status">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-lime text-brand-ink">
            <CheckIcon width={26} height={26} strokeWidth={2.5} />
          </div>
          <h1 className="mt-4 font-display text-2xl font-extrabold text-brand-ink md:text-3xl">{t('wzOkTitle')}</h1>
          <p className="mt-2 text-muted">{t('wzOkDesc')}</p>
          <dl className="mx-auto mt-5 max-w-xs space-y-1.5 rounded-xl bg-slate-50 p-4 text-sm">
            <div className="flex justify-between gap-4"><dt className="text-muted">{t('prRef')}</dt><dd className="font-mono font-bold text-brand-ink" dir="ltr">{done.reference}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">{t('wzOkItems')}</dt><dd className="font-bold text-brand-ink">{done.count}</dd></div>
          </dl>
          <button type="button" onClick={reset} className="mt-6 inline-flex h-12 items-center justify-center rounded-lg bg-brand-ink px-8 font-semibold text-brand-bone transition hover:bg-brand-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink">
            {t('wzAnother')}
          </button>
        </div>
      </div>
    );
  }

  const text = (id: string, key: keyof Form, labelKey: Parameters<typeof t>[0], extra: { required?: boolean; type?: string; ltr?: boolean; max: number; auto?: string }) => (
    <div>
      <label htmlFor={id} className={label}>
        {t(labelKey)}
        {extra.required ? null : <span className="ms-1 font-normal text-muted">({t('wzOptional')})</span>}
      </label>
      <input
        id={id}
        type={extra.type ?? 'text'}
        dir={extra.ltr ? 'ltr' : undefined}
        className={`${field} ${extra.ltr ? 'text-start' : ''}`}
        value={form[key]}
        onChange={set(key)}
        maxLength={extra.max}
        autoComplete={extra.auto}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `${id}-err` : undefined}
      />
      {errors[key] ? <p id={`${id}-err`} className={errorText}>{errors[key]}</p> : null}
    </div>
  );

  return (
    <div className="container-xl py-10 md:py-14">
      <div className="mx-auto max-w-3xl">
        <span className="inline-flex w-fit items-center gap-2 rounded-full bg-brand-ink px-4 py-1.5 text-sm font-bold text-brand-lime">
          <BoxIcon width={16} height={16} />B2B
        </span>
        <h1 className="mt-3 font-display text-3xl font-extrabold text-brand-ink md:text-4xl">{t('wholesaleTitle')}</h1>
        <p className="mt-2 max-w-2xl text-muted">{t('wzSub')}</p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-3">
          {benefits.map((b) => (
            <li key={b.text} className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold text-brand-ink">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-lime text-brand-ink" aria-hidden="true">{b.icon}</span>
              {b.text}
            </li>
          ))}
        </ul>

        <form onSubmit={submit} noValidate className="mt-8 space-y-6">
          <section aria-labelledby="ws-biz" className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <h2 id="ws-biz" className="text-lg font-extrabold text-brand-ink">{t('wzSecBiz')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {text('ws-business', 'businessName', 'businessName', { required: true, max: 120, auto: 'organization' })}
              {text('ws-contact', 'contactPerson', 'contactPerson', { required: true, max: 80, auto: 'name' })}
              {text('ws-phone', 'phone', 'mobile', { required: true, type: 'tel', ltr: true, max: 20, auto: 'tel' })}
              <div>
                <label htmlFor="ws-whatsapp" className={label}>
                  {t('whatsapp')}<span className="ms-1 font-normal text-muted">({t('wzOptional')})</span>
                </label>
                <input
                  id="ws-whatsapp"
                  type="tel"
                  dir="ltr"
                  className={`${field} text-start disabled:bg-slate-100 disabled:text-brand-ink/60`}
                  value={whatsappValue}
                  onChange={set('whatsapp')}
                  disabled={sameAsPhone}
                  maxLength={20}
                  autoComplete="tel"
                  aria-invalid={Boolean(errors.whatsapp)}
                  aria-describedby={errors.whatsapp ? 'ws-whatsapp-err' : undefined}
                />
                <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm text-brand-ink">
                  <input type="checkbox" className="h-4 w-4 accent-brand-ink" checked={sameAsPhone} onChange={(e) => { setSameAsPhone(e.target.checked); clear('whatsapp'); }} />
                  {t('wzSame')}
                </label>
                {errors.whatsapp ? <p id="ws-whatsapp-err" className={errorText}>{errors.whatsapp}</p> : null}
              </div>
              {text('ws-email', 'email', 'email', { type: 'email', ltr: true, max: 120, auto: 'email' })}
              {text('ws-city', 'city', 'city', { max: 80, auto: 'address-level2' })}
              <div className="sm:col-span-2">
                <label htmlFor="ws-address" className={label}>{t('wzAddress')}</label>
                <textarea
                  id="ws-address"
                  rows={2}
                  className={field}
                  value={form.address}
                  onChange={set('address')}
                  maxLength={300}
                  placeholder={t('wzAddressHint')}
                  autoComplete="street-address"
                  aria-required="true"
                  aria-invalid={Boolean(errors.address)}
                  aria-describedby={errors.address ? 'ws-address-err' : undefined}
                />
                {errors.address ? <p id="ws-address-err" className={errorText}>{errors.address}</p> : null}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="ws-type" className={label}>
                  {t('businessType')}<span className="ms-1 font-normal text-muted">({t('wzOptional')})</span>
                </label>
                <select id="ws-type" className={field} value={form.businessType} onChange={set('businessType')}>
                  <option value="">{t('wzTypePick')}</option>
                  {TYPES.map((k) => <option key={k} value={t(k)}>{t(k)}</option>)}
                </select>
              </div>
            </div>
          </section>

          <section aria-labelledby="ws-items" className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <h2 id="ws-items" className="text-lg font-extrabold text-brand-ink">{t('wzSecItems')}</h2>
            <ul className="mt-4 space-y-4">
              {items.map((it, idx) => {
                const n = idx + 1;
                return (
                  <li key={it.uid} className="rounded-xl border border-border bg-background p-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-extrabold text-brand-ink">{t('wzItemN').replace('{n}', String(n))}</span>
                      {items.length > 1 ? (
                        <button type="button" onClick={() => removeItem(it.uid)} aria-label={t('wzRemove').replace('{n}', String(n))} className="grid h-9 w-9 place-items-center rounded-lg text-brand-ink/70 transition hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-red-700">
                          <CloseIcon width={18} height={18} />
                        </button>
                      ) : null}
                    </div>
                    <div className="mt-2 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                      <div>
                        <label htmlFor={`ws-item-${it.uid}`} className={label}>{t('wzItemName')}</label>
                        <input id={`ws-item-${it.uid}`} className={field} value={it.productName} onChange={(e) => setItem(it.uid, 'productName', e.target.value)} placeholder={t('wzItemNamePh')} maxLength={200} aria-invalid={Boolean(errors[`item-${it.uid}`])} aria-describedby={errors[`item-${it.uid}`] ? `ws-item-${it.uid}-err` : undefined} />
                        {errors[`item-${it.uid}`] ? <p id={`ws-item-${it.uid}-err`} className={errorText}>{errors[`item-${it.uid}`]}</p> : null}
                      </div>
                      <div>
                        <label htmlFor={`ws-code-${it.uid}`} className={label}>{t('wzItemCode')}<span className="ms-1 font-normal text-muted">({t('wzOptional')})</span></label>
                        <input id={`ws-code-${it.uid}`} dir="ltr" className={`${field} text-start`} value={it.partCode} onChange={(e) => setItem(it.uid, 'partCode', e.target.value)} maxLength={64} autoComplete="off" />
                      </div>
                      {models.length > 0 ? (
                        <div>
                          <label htmlFor={`ws-model-${it.uid}`} className={label}>{t('prVehicle')}<span className="ms-1 font-normal text-muted">({t('wzOptional')})</span></label>
                          <select id={`ws-model-${it.uid}`} className={field} value={it.modelId} onChange={(e) => setItem(it.uid, 'modelId', e.target.value)}>
                            <option value="">{t('prVehicleNone')}</option>
                            {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          </select>
                        </div>
                      ) : null}
                      <div>
                        <label htmlFor={`ws-qty-${it.uid}`} className={label}>{t('quantity')}</label>
                        <input id={`ws-qty-${it.uid}`} type="number" inputMode="numeric" min={1} max={MAX_QTY} dir="ltr" className={`${field} text-start`} value={it.quantity} onChange={(e) => setItem(it.uid, 'quantity', e.target.value)} aria-invalid={Boolean(errors[`qty-${it.uid}`])} aria-describedby={errors[`qty-${it.uid}`] ? `ws-qty-${it.uid}-err` : undefined} />
                        {errors[`qty-${it.uid}`] ? <p id={`ws-qty-${it.uid}-err`} className={errorText}>{errors[`qty-${it.uid}`]}</p> : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            {items.length >= MAX_ITEMS ? <p className="mt-3 text-sm text-muted">{t('wzMaxItems')}</p> : null}
            <button type="button" onClick={addItem} disabled={items.length >= MAX_ITEMS} className="mt-4 inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-border px-5 text-sm font-bold text-brand-ink transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-50">
              <span aria-hidden="true" className="text-lg leading-none">+</span>{t('wzAddItem')}
            </button>
          </section>

          <section aria-labelledby="ws-notes" className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
            <h2 id="ws-notes" className="text-lg font-extrabold text-brand-ink">{t('wzSecNotes')}</h2>
            <label htmlFor="ws-notes-text" className="sr-only">{t('notes')}</label>
            <textarea id="ws-notes-text" rows={4} maxLength={1000} className={`${field} h-auto py-3`} value={form.notes} onChange={set('notes')} placeholder={t('wzNotesPh')} />
          </section>

          {Object.keys(errors).length > 0 ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{t('wzFixErrors')}</p> : null}
          {problem ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{problem}</p> : null}

          <button type="submit" disabled={sending} aria-busy={sending} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-lime font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-70">
            {sending ? (<><CarLoader size="xs" className="[&>svg]:w-9" />{t('wzSending')}</>) : t('submitWholesale')}
          </button>
        </form>
      </div>
    </div>
  );
}
