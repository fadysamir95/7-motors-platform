'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { classifyCheckoutError, type CheckoutFailure, type Problem } from '@/lib/checkout-errors';
import { normalizeEgyptMobile } from '@/lib/phone';
import { fetchCart, notifyCartChanged, type CartItem } from '@/lib/cart';
import { newId } from '@/lib/uuid';
import { formatPrice } from '@/lib/format';
import { unitPrice } from '@/lib/pricing';
import { partName } from '@/lib/part-name';
import PhotoImage from '@/components/PhotoImage';
import { useLocale } from '@/components/LocaleProvider';
import { ButtonLink } from '@/components/ui/Button';
import CarLoader from '@/components/ui/CarLoader';
import PriceText from '@/components/PriceText';
import { ArrowIcon, CashIcon, CheckIcon, CreditCardIcon, PartsIcon, StoreIcon, TruckIcon } from '@/components/ui/Icons';

type Form = {
  guestName: string;
  guestPhone: string;
  deliveryAddress: string;
  notes: string;
  paymentMethod: 'CASH' | 'CARD';
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
};
type CartState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: CartItem[] };

const CONTACT_KEY = 'checkoutContact';
const ORDER_TIMEOUT_MS = 20_000;

const input =
  'mt-1.5 w-full rounded-xl border bg-card px-4 text-base text-brand-ink placeholder:text-brand-ink/40 focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40';

function readContact(): { guestName: string; guestPhone: string } | null {
  try {
    const raw = localStorage.getItem(CONTACT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function CheckoutPage() {
  const { t, locale } = useLocale();
  const router = useRouter();
  const [cart, setCart] = useState<CartState>({ status: 'loading' });
  const [form, setForm] = useState<Form>({
    guestName: '',
    guestPhone: '',
    deliveryAddress: '',
    notes: '',
    paymentMethod: 'CASH',
    fulfillmentMethod: 'PICKUP',
  });
  const [errors, setErrors] = useState<Partial<Record<'guestName' | 'guestPhone' | 'deliveryAddress', string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [remembered, setRemembered] = useState(false);
  const [failure, setFailure] = useState<CheckoutFailure | null>(null);
  const [priceWas, setPriceWas] = useState<number | null>(null);
  // One key per page visit: a double click or a retry can never create two orders.
  const idempotencyKey = useRef<string>('');
  const placed = useRef(false);

  // The app keeps a page alive (with its state) after you leave it. Once the order went through, leaving this page
  // empties the form's cart view and issues a fresh key, so coming back never shows a stuck button or the old cart.
  useEffect(
    () => () => {
      if (!placed.current) return;
      placed.current = false;
      idempotencyKey.current = newId();
      setCart({ status: 'ready', items: [] });
      setSubmitting(false);
    },
    [],
  );

  useEffect(() => {
    idempotencyKey.current = newId();
    let alive = true;
    fetchCart()
      .then((c) => alive && setCart({ status: 'ready', items: c?.items ?? [] }))
      .catch(() => alive && setCart({ status: 'error' }));
    const saved = readContact();
    if (saved?.guestName || saved?.guestPhone) {
      Promise.resolve().then(() => {
        if (!alive) return;
        setForm((f) => ({ ...f, guestName: saved.guestName ?? '', guestPhone: saved.guestPhone ?? '' }));
        setRemembered(true);
      });
    }
    return () => {
      alive = false;
    };
  }, []);

  const items = cart.status === 'ready' ? cart.items : [];
  const total = items.reduce((s, i) => s + unitPrice(i.product) * i.quantity, 0);
  const units = items.reduce((s, i) => s + i.quantity, 0);
  const itemName = (i: CartItem) => partName(i.product.translations, i.product.sku);
  // Parts the cart still holds but that cannot be bought as chosen. The server checks again when the order is placed.
  const gone = items.filter((i) => i.product.isActive === false || i.product.isPublished === false || !i.product.inventory);
  const short = items.filter((i) => !gone.includes(i) && i.product.inventory && i.product.inventory.stock - (i.product.inventory.reserved ?? 0) < i.quantity);
  const blocked = gone.length + short.length > 0;
  const delivery = form.fulfillmentMethod === 'DELIVERY';
  const nameOf = (p: Problem) => {
    const item = items.find((i) => i.product.id === p.productId);
    return item ? itemName(item) : p.sku;
  };
  const lineStock = (i: CartItem) => Math.max(0, (i.product.inventory?.stock ?? 0) - (i.product.inventory?.reserved ?? 0));

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => (key in e ? Object.fromEntries(Object.entries(e).filter(([k2]) => k2 !== key)) : e));
  };

  const validate = () => {
    const next: typeof errors = {};
    if (form.guestName.trim().length < 2) next.guestName = t('coErrName');
    if (!form.guestPhone.trim()) next.guestPhone = t('prRequired');
    else if (!normalizeEgyptMobile(form.guestPhone)) next.guestPhone = t('prPhoneInvalid');
    if (form.fulfillmentMethod === 'DELIVERY' && form.deliveryAddress.trim().length < 5) next.deliveryAddress = t('coErrAddress');
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) document.getElementById(`co-${first}`)?.focus();
    return Object.keys(next).length === 0;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || blocked || !validate()) return;
    setSubmitting(true);
    setServerError(null);
    setFailure(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ORDER_TIMEOUT_MS);
    try {
      const order = await api('/orders/checkout', {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          paymentMethod: form.paymentMethod,
          fulfillmentMethod: form.fulfillmentMethod,
          guestName: form.guestName.trim(),
          guestPhone: form.guestPhone.trim(),
          ...(delivery ? { deliveryAddress: form.deliveryAddress.trim() } : {}),
          ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
          idempotencyKey: idempotencyKey.current,
          // The total the customer is looking at. The server never charges it: it refuses if the real total differs.
          expectedSubtotal: (Math.round(total * 100) / 100).toFixed(2),
        }),
      });
      try {
        localStorage.setItem(CONTACT_KEY, JSON.stringify({ guestName: form.guestName.trim(), guestPhone: form.guestPhone.trim() }));
        // The confirmation page shows this summary: the order endpoint itself is staff-only.
        sessionStorage.setItem(
          'lastOrder',
          JSON.stringify({
            id: order.id,
            orderNumber: order.orderNumber,
            total: order.total,
            shippingFee: order.shippingFee,
            shippingPending: order.shippingPending,
            paymentMethod: order.paymentMethod,
            paymentStatus: order.paymentStatus,
            fulfillmentMethod: order.fulfillmentMethod,
            token: order.confirmationToken,
          }),
        );
      } catch {
        // Storage can be blocked; the confirmation page copes without it.
      }
      notifyCartChanged();
      placed.current = true; // the button stays disabled until the page is left, so a double click cannot order twice
      // The token lets a guest reopen the confirmation. It travels in the #fragment, which browsers never send to servers.
      router.push(`/orders/success/${order.id}${order.confirmationToken ? `#t=${order.confirmationToken}` : ''}`);
    } catch (err) {
      const result = classifyCheckoutError(err instanceof DOMException && err.name === 'AbortError' ? new TypeError('timeout') : err);
      setFailure(result);
      if (result.kind === 'fields') {
        setErrors((prev) => ({
          ...prev,
          ...(result.fields.guestName ? { guestName: t('coErrName') } : {}),
          ...(result.fields.guestPhone ? { guestPhone: t('prPhoneInvalid') } : {}),
          ...(result.fields.deliveryAddress ? { deliveryAddress: t('coErrAddress') } : {}),
        }));
      }
      if (result.kind === 'price') setPriceWas(total);
      // Whatever changed on the server, show the customer the cart as it is now (their entries stay as typed).
      if (result.kind === 'price' || result.kind === 'stock' || result.kind === 'unavailable') {
        fetchCart().then((c) => setCart({ status: 'ready', items: c?.items ?? [] })).catch(() => undefined);
      }
      setSubmitting(false);
    } finally {
      clearTimeout(timer);
    }
  };

  const failureText: Record<'rate' | 'network' | 'server' | 'empty' | 'fields', string> = {
    rate: t('coRate'),
    network: t('coNetwork'),
    server: t('coServer'),
    empty: t('coEmptyCart'),
    fields: t('coFieldsFix'),
  };

  return (
    <div>
      <section aria-labelledby="co-title" className="bg-brand-ink text-brand-bone">
        <div className="container-xl py-8 md:py-10">
          <ol className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold" aria-label={`${t('coStepCart')} → ${t('coStepDetails')} → ${t('coStepDone')}`}>
            <li className="inline-flex items-center gap-2 text-brand-bone/70">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-bone/15"><CheckIcon width={14} height={14} strokeWidth={3} /></span>
              <Link href="/cart" className="underline-offset-4 hover:underline">{t('coStepCart')}</Link>
            </li>
            <li aria-hidden="true" className="h-px w-6 bg-brand-bone/30" />
            <li className="inline-flex items-center gap-2 text-brand-lime" aria-current="step">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-lime text-xs font-extrabold text-brand-ink">2</span>
              {t('coStepDetails')}
            </li>
            <li aria-hidden="true" className="h-px w-6 bg-brand-bone/30" />
            <li className="inline-flex items-center gap-2 text-brand-bone/60">
              <span className="grid h-6 w-6 place-items-center rounded-full border border-brand-bone/35 text-xs font-extrabold">3</span>
              {t('coStepDone')}
            </li>
          </ol>
          <h1 id="co-title" className="font-display mt-4 text-3xl font-extrabold md:text-4xl">{t('checkout')}</h1>
          <p className="mt-1.5 text-brand-bone/75">{t('coSub')}</p>
        </div>
      </section>

      <div className="container-xl py-8 md:py-10">
        {cart.status === 'loading' ? (
          <div className="grid min-h-[40vh] place-items-center"><CarLoader size="lg" label={t('loadingLabel')} /></div>
        ) : null}

        {cart.status === 'error' ? (
          <div role="alert" className="mx-auto max-w-xl rounded-2xl bg-red-50 p-6 text-center font-semibold text-red-800">{t('cartErrorTitle')}</div>
        ) : null}

        {cart.status === 'ready' && items.length === 0 ? (
          <div className="mx-auto flex max-w-xl flex-col items-center rounded-3xl bg-brand-ink px-6 py-14 text-center text-brand-bone">
            <CarLoader tone="bone" still />
            <h2 className="mt-6 text-xl font-extrabold md:text-2xl">{t('cartEmptyTitle')}</h2>
            <p className="mx-auto mt-2 max-w-md text-brand-bone/75">{t('cartEmptyDesc')}</p>
            <ButtonLink href="/vehicles" size="lg" className="mt-7">
              {t('cartEmptyCta')}
              <ArrowIcon width={16} height={16} />
            </ButtonLink>
          </div>
        ) : null}

        {cart.status === 'ready' && items.length > 0 ? (
          <form onSubmit={submit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-8">
            <div className="space-y-5">
              {/* 1. contact */}
              <fieldset className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
                <legend className="sr-only">{t('coContact')}</legend>
                <h2 className="flex items-center gap-3 text-lg font-extrabold text-brand-ink">
                  <StepBadge n={1} />
                  {t('coContact')}
                </h2>
                {remembered ? <p className="mt-2 text-sm text-muted">{t('coRemembered')}</p> : null}
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="co-guestName" className="text-sm font-bold text-brand-ink">{t('fullName')} <span aria-hidden="true" className="text-red-700">*</span><span className="sr-only">({t('coReq')})</span></label>
                    <input suppressHydrationWarning id="co-guestName" autoComplete="name" maxLength={80} value={form.guestName} onChange={(e) => set('guestName', e.target.value)} aria-invalid={Boolean(errors.guestName)} aria-describedby={errors.guestName ? 'co-guestName-err' : undefined} className={`${input} h-12 ${errors.guestName ? 'border-red-600' : 'border-border'}`} />
                    {errors.guestName ? <p id="co-guestName-err" className="mt-1 text-sm font-semibold text-red-700">{errors.guestName}</p> : null}
                  </div>
                  <div>
                    <label htmlFor="co-guestPhone" className="text-sm font-bold text-brand-ink">{t('mobile')} <span aria-hidden="true" className="text-red-700">*</span><span className="sr-only">({t('coReq')})</span></label>
                    <input suppressHydrationWarning id="co-guestPhone" type="tel" dir="ltr" autoComplete="tel" inputMode="tel" maxLength={20} value={form.guestPhone} onChange={(e) => set('guestPhone', e.target.value)} aria-invalid={Boolean(errors.guestPhone)} placeholder="01012345678" aria-describedby={errors.guestPhone ? 'co-guestPhone-err' : 'co-guestPhone-hint'} className={`${input} h-12 text-start ${errors.guestPhone ? 'border-red-600' : 'border-border'}`} />
                    {errors.guestPhone ? <p id="co-guestPhone-err" className="mt-1 text-sm font-semibold text-red-700">{errors.guestPhone}</p> : <p id="co-guestPhone-hint" className="mt-1 text-xs text-muted">{t('coPhoneHint')}</p>}
                  </div>
                </div>
              </fieldset>

              {/* 2. receiving */}
              <fieldset className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
                <legend className="sr-only">{t('coReceive')}</legend>
                <h2 className="flex items-center gap-3 text-lg font-extrabold text-brand-ink">
                  <StepBadge n={2} />
                  {t('coReceive')}
                </h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Choice name="fulfillment" checked={form.fulfillmentMethod === 'PICKUP'} onChange={() => set('fulfillmentMethod', 'PICKUP')} icon={<StoreIcon width={22} height={22} />} title={t('branchPickup')} desc={t('coPickupDesc')} />
                  <Choice name="fulfillment" checked={form.fulfillmentMethod === 'DELIVERY'} onChange={() => set('fulfillmentMethod', 'DELIVERY')} icon={<TruckIcon width={22} height={22} />} title={t('homeDelivery')} desc={t('coDeliveryDesc')} />
                </div>
                {form.fulfillmentMethod === 'DELIVERY' ? (
                  <div className="mt-4">
                    <label htmlFor="co-deliveryAddress" className="text-sm font-bold text-brand-ink">{t('coAddress')} <span aria-hidden="true" className="text-red-700">*</span><span className="sr-only">({t('coReq')})</span></label>
                    <textarea suppressHydrationWarning id="co-deliveryAddress" rows={3} maxLength={300} value={form.deliveryAddress} onChange={(e) => set('deliveryAddress', e.target.value)} placeholder={t('coAddressPlaceholder')} aria-invalid={Boolean(errors.deliveryAddress)} aria-describedby={errors.deliveryAddress ? 'co-deliveryAddress-err' : undefined} className={`${input} py-3 ${errors.deliveryAddress ? 'border-red-600' : 'border-border'}`} />
                    {errors.deliveryAddress ? <p id="co-deliveryAddress-err" className="mt-1 text-sm font-semibold text-red-700">{errors.deliveryAddress}</p> : null}
                  </div>
                ) : null}
              </fieldset>

              {/* 3. payment */}
              <fieldset className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
                <legend className="sr-only">{t('coPayment')}</legend>
                <h2 className="flex items-center gap-3 text-lg font-extrabold text-brand-ink">
                  <StepBadge n={3} />
                  {t('coPayment')}
                </h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Choice name="payment" checked={form.paymentMethod === 'CASH'} onChange={() => set('paymentMethod', 'CASH')} icon={<CashIcon width={22} height={22} />} title={t('cash')} />
                  <Choice name="payment" checked={form.paymentMethod === 'CARD'} onChange={() => set('paymentMethod', 'CARD')} icon={<CreditCardIcon width={22} height={22} />} title={t('card')} />
                </div>
                <div className="mt-5">
                  <label htmlFor="co-notes" className="text-sm font-bold text-brand-ink">{t('coNotes')}</label>
                  <textarea suppressHydrationWarning id="co-notes" rows={2} maxLength={500} value={form.notes} onChange={(e) => set('notes', e.target.value)} className={`${input} border-border py-3`} />
                </div>
              </fieldset>
            </div>

            {/* summary */}
            <aside aria-labelledby="co-summary" className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6 lg:sticky lg:top-24">
              <div className="flex items-baseline justify-between gap-3">
                <h2 id="co-summary" className="text-lg font-extrabold text-brand-ink">{t('cartSummary')}</h2>
                <Link href="/cart" className="text-sm font-semibold text-brand-ink underline underline-offset-4">{t('coBackToCart')}</Link>
              </div>
              <ul className="mt-4 max-h-72 space-y-3 overflow-y-auto pe-1">
                {items.map((i) => {
                  const photo = i.product.images?.[0]?.url;
                  return (
                    <li key={i.id} className="flex items-center gap-3">
                      <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                        {photo ? (
                          <PhotoImage url={photo} alt="" sizes="48px" className="object-cover" />
                        ) : (
                          <div className="grid h-full w-full place-items-center text-slate-400" aria-hidden="true"><PartsIcon width={20} height={20} strokeWidth={1.4} /></div>
                        )}
                        <span className="absolute -end-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand-ink px-1 text-[0.7rem] font-extrabold text-brand-bone">{i.quantity}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-sm font-semibold leading-snug text-brand-ink">{itemName(i)}</p>
                        {gone.includes(i) ? <p className="text-xs font-bold text-red-700">{t('coGoneTitle')}</p> : short.includes(i) ? <p className="text-xs font-bold text-red-700">{t('coStockLeft').replace('{available}', String(lineStock(i)))}</p> : null}
                      </div>
                      <p className="shrink-0 text-sm font-bold text-brand-ink" dir="ltr">{formatPrice(unitPrice(i.product) * i.quantity, locale)}</p>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted">
                <span>{t('cartSubtotal')} ({units === 1 ? t('cartCountOne') : t('cartCount').replace('{n}', String(units))})</span>
                <span className="font-semibold text-brand-ink" dir="ltr">{formatPrice(total, locale)}</span>
              </div>
              <div className="mt-2 flex items-start justify-between gap-3 text-sm text-muted">
                <span>{t('cartShipping')}</span>
                <span className="text-end font-semibold text-brand-ink">{delivery ? t('coShipLater') : t('coPickupNoShip')}</span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-3">
                <span className="font-bold text-brand-ink">{delivery ? t('coProductsTotal') : t('cartEstimatedTotal')}</span>
                <span className="text-end">
                  <span className="block text-3xl text-brand-ink" dir="ltr"><PriceText value={formatPrice(total, locale)} /></span>
                  {delivery ? <span className="block text-xs font-semibold text-muted">{t('coNotFinal')}</span> : null}
                </span>
              </div>

              {failure && failure.kind === 'price' ? (
                <div role="alert" className="mt-4 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
                  <p className="font-extrabold">{t('coPriceTitle')}</p>
                  <p className="mt-1 font-semibold">{t('coPriceChanged').replace('{now}', formatPrice(total, locale)).replace('{was}', formatPrice(priceWas ?? total, locale))}</p>
                </div>
              ) : null}
              {failure && (failure.kind === 'stock' || failure.kind === 'unavailable') ? (
                <div role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-900">
                  <p className="font-extrabold">{t(failure.kind === 'stock' ? 'coStockTitle' : 'coGoneTitle')}</p>
                  <ul className="mt-1 list-disc ps-5 font-semibold">
                    {failure.items.map((p) => (
                      <li key={p.productId}>{failure.kind === 'stock' ? t('coStockLine').replace('{name}', nameOf(p)).replace('{available}', String(p.available ?? 0)).replace('{requested}', String(p.requested ?? 0)) : nameOf(p)}</li>
                    ))}
                  </ul>
                  {failure.kind === 'unavailable' ? <p className="mt-1">{t('coGoneHint')}</p> : null}
                  <Link href="/cart" className="mt-2 inline-block font-bold underline underline-offset-4">{t('coFixCart')}</Link>
                </div>
              ) : null}
              {failure && (failure.kind === 'rate' || failure.kind === 'network' || failure.kind === 'server' || failure.kind === 'empty' || failure.kind === 'fields') ? (
                <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800">
                  {failureText[failure.kind]}{' '}
                  {failure.kind === 'empty' ? <Link href="/cart" className="underline underline-offset-4">{t('coBackToCart')}</Link> : null}
                </p>
              ) : null}
              {blocked && !failure ? (
                <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800">
                  {t(gone.length ? 'coGoneTitle' : 'coStockTitle')}.{' '}
                  <Link href="/cart" className="underline underline-offset-4">{t('coFixCart')}</Link>
                </p>
              ) : null}

              {serverError ? (
                <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-800">
                  {serverError}{' '}
                  <Link href="/cart" className="underline underline-offset-4">{t('coBackToCart')}</Link>
                </p>
              ) : null}

              <button
                type="submit"
                disabled={submitting || blocked}
                aria-busy={submitting}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-lime px-6 py-3.5 text-base font-semibold text-brand-ink transition hover:bg-[color-mix(in_srgb,var(--lime)_82%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-70"
              >
                {submitting ? (
                  <>
                    <CarLoader size="xs" className="[&>svg]:w-9" />
                    {t('coPlacing')}
                  </>
                ) : (
                  <>
                    {t('coPlace')}
                    <ArrowIcon width={16} height={16} />
                  </>
                )}
              </button>
            </aside>
          </form>
        ) : null}
      </div>
    </div>
  );
}

function StepBadge({ n }: { n: number }) {
  return <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-ink text-sm font-extrabold text-brand-bone">{n}</span>;
}

/** A selectable card backed by a real radio input, so keyboard and screen readers work natively. */
function Choice({
  name,
  checked,
  onChange,
  icon,
  title,
  desc,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  icon: React.ReactNode;
  title: string;
  desc?: string;
}) {
  return (
    <label
      className={`relative flex cursor-pointer items-start gap-3 rounded-xl border-2 p-4 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink ${
        checked ? 'border-brand-ink bg-brand-ink/[0.04]' : 'border-border hover:border-brand-ink/40'
      }`}
    >
      <input suppressHydrationWarning type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${checked ? 'bg-brand-ink text-brand-lime' : 'bg-slate-100 text-brand-ink'}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold text-brand-ink">{title}</span>
        {desc ? <span className="mt-0.5 block text-sm text-muted">{desc}</span> : null}
      </span>
      <span aria-hidden="true" className={`mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${checked ? 'border-brand-ink bg-brand-ink text-brand-lime' : 'border-border'}`}>
        {checked ? <CheckIcon width={12} height={12} strokeWidth={3.5} /> : null}
      </span>
    </label>
  );
}
