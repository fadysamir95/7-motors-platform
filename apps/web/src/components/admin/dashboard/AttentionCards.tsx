'use client';
import Link from 'next/link';
import { useLocale } from '@/components/LocaleProvider';
import { ArrowIcon, CalendarIcon, CheckCircleIcon } from '@/components/ui/Icons';
import { OrdersIcon, PackageIcon } from '@/components/admin/AdminIcons';
import type { TranslationKey } from '@/lib/i18n';
import type { Stats } from './types';

const AlertIcon = (p: React.SVGProps<SVGSVGElement>) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" />
  </svg>
);

const TONES = {
  green: { box: 'border-green-200 bg-green-50', icon: 'bg-green-100 text-green-700' },
  amber: { box: 'border-amber-200 bg-amber-50', icon: 'bg-amber-100 text-amber-700' },
  blue: { box: 'border-blue-200 bg-blue-50', icon: 'bg-blue-100 text-blue-700' },
  red: { box: 'border-red-200 bg-red-50', icon: 'bg-red-100 text-red-700' },
} as const;

type Item = { href: string; label: TranslationKey; count: number | null; tone: keyof typeof TONES; icon: React.ReactNode; linkLabel: TranslationKey };

/**
 * The four things that may need someone today, each with its real count and a link to the filtered list. A count of zero
 * is shown plainly (no color, a tick) so the section only draws the eye when there is something to do. A card whose count
 * the person's role may not see is left out.
 */
export default function AttentionCards({ alerts, num }: { alerts: Stats['alerts']; num: (n: number) => string }) {
  const { t } = useLocale();
  const items: Item[] = [
    { href: '/admin/products?lowStock=out', label: 'dbxAttOut', count: alerts.outOfStock, tone: 'red', icon: <AlertIcon />, linkLabel: 'dbxViewProducts' },
    { href: '/admin/products?lowStock=low', label: 'dbxAttLow', count: alerts.lowStock, tone: 'blue', icon: <PackageIcon width={22} height={22} />, linkLabel: 'dbxViewProducts' },
    { href: '/admin/bookings?scope=all&status=PENDING_CONFIRMATION', label: 'dbxAttBookings', count: alerts.bookingsAwaitingConfirmation, tone: 'amber', icon: <CalendarIcon width={22} height={22} />, linkLabel: 'dbxViewBookings' },
    { href: '/admin/orders', label: 'dbxAttNew', count: alerts.ordersAwaitingPayment, tone: 'green', icon: <OrdersIcon width={22} height={22} />, linkLabel: 'dbxViewOrders' },
  ];
  const visible = items.filter((i) => i.count !== null);
  if (!visible.length) return null;
  return (
    <section aria-labelledby="needs-attention">
      <h2 id="needs-attention" className="flex items-center gap-2 text-xl font-extrabold text-brand-ink">
        {t('admNeedsAttention')}
        <AlertIcon width={20} height={20} className="text-brand-lime-dark" />
      </h2>
      <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {visible.map((i) => {
          const zero = (i.count ?? 0) === 0;
          const tone = TONES[i.tone];
          return (
            <li key={i.label}>
              <Link
                href={i.href}
                className={`group flex h-full flex-col justify-between gap-4 rounded-2xl border p-4 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink ${zero ? 'border-border bg-card' : tone.box}`}
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-sm font-extrabold text-brand-ink">{t(i.label)}</span>
                    {zero ? (
                      <span className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-muted"><CheckCircleIcon width={18} height={18} className="text-green-600" />{t('dbxAllGood')}</span>
                    ) : (
                      <span className="mt-1 block text-4xl font-extrabold leading-tight text-brand-ink" dir="ltr" style={{ textAlign: 'start' }}>{num(i.count ?? 0)}</span>
                    )}
                  </span>
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${zero ? 'bg-brand-ink/5 text-brand-ink/40' : tone.icon}`}>{i.icon}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-ink/70 transition group-hover:text-brand-ink">
                  {t(i.linkLabel)}
                  <ArrowIcon width={15} height={15} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
