'use client';
import { useLocale } from '@/components/LocaleProvider';
import { businessWhatsApp } from '@/lib/whatsapp';
import { siteConfig } from '@/lib/site-config';
import { CashIcon, TruckIcon } from '@/components/ui/Icons';

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);
const ReturnIcon = () => <Svg><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></Svg>;
const ChatIcon = () => <Svg><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.7A8 8 0 1 1 21 12z" /></Svg>;

/**
 * "Buy with confidence": short facts under the price and in the cart. Only facts that are true are shown: cash and card are the payment choices in checkout, and the shipping price is set by the shipping company. Return days, delivery time and the
 * WhatsApp line appear only when the business configured them (NEXT_PUBLIC_RETURN_DAYS, NEXT_PUBLIC_DELIVERY_DAYS, a
 * WhatsApp or phone number), so no promise is ever invented.
 */
export default function TrustStrip({ omitShipping = false, className = '' }: { omitShipping?: boolean; className?: string }) {
  const { t } = useLocale();
  const items: { key: string; icon: React.ReactNode; text: string }[] = [
    { key: 'payment', icon: <CashIcon width={18} height={18} />, text: t('tsPayment') },
  ];
  if (!omitShipping) items.push({ key: 'ship', icon: <TruckIcon width={18} height={18} />, text: t('tsShipping') });
  if (siteConfig.deliveryDays) items.push({ key: 'delivery', icon: <TruckIcon width={18} height={18} />, text: t('tsDelivery').replace('{n}', siteConfig.deliveryDays) });
  if (siteConfig.returnDays) items.push({ key: 'return', icon: <ReturnIcon />, text: t('tsReturn').replace('{n}', String(siteConfig.returnDays)) });
  if (businessWhatsApp()) items.push({ key: 'wa', icon: <ChatIcon />, text: t('tsWhatsApp') });

  return (
    <ul className={`space-y-2 rounded-xl border border-border bg-card p-3 ${className}`} aria-label={t('tsLabel')}>
      {items.map((i) => (
        <li key={i.key} className="flex items-start gap-2.5 text-xs font-semibold leading-snug text-brand-ink">
          <span className="mt-px shrink-0 text-brand-ink/70">{i.icon}</span>
          <span>{i.text}</span>
        </li>
      ))}
    </ul>
  );
}
