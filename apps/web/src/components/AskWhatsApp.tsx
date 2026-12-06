'use client';
import { useLocale } from '@/components/LocaleProvider';
import { formatPrice } from '@/lib/format';
import { carLabel, useMyCar } from '@/lib/my-car';
import { partName } from '@/lib/part-name';
import { unitPrice } from '@/lib/pricing';
import { partUrl } from '@/lib/site-url';
import { businessWhatsApp, whatsappLink } from '@/lib/whatsapp';
import type { PartProduct } from '@/components/PartDetails';

/**
 * "Ask / order on WhatsApp": opens the business number with the part already described (name, code, price, link and,
 * when the shopper saved one, their car), so the buyer only presses send. Nothing is sent by the site. It renders
 * nothing when no business number is configured.
 */
export default function AskWhatsApp({ product, inStock, compact = false, className = '' }: { product: PartProduct; inStock: boolean; compact?: boolean; className?: string }) {
  const { t, locale } = useLocale();
  const car = useMyCar();
  const number = businessWhatsApp();
  if (!number) return null;

  const lines = [
    t('waMsgIntro'),
    partName(product.translations, product.sku),
    `${t('waMsgCode')}: ${product.partCode || product.sku}`,
    `${t('waMsgPrice')}: ${formatPrice(unitPrice(product), locale)}`,
    partUrl(product.id),
    ...(car ? [`${t('waMsgCar')}: ${carLabel(car)}`] : []),
  ];
  const label = compact ? t('waShort') : inStock ? t('waAsk') : t('waAskStock');
  return (
    <a
      href={whatsappLink(lines.join('\n'), number)}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center justify-center gap-2 rounded-lg border border-border font-bold text-brand-ink transition hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink ${compact ? 'h-9 px-3 text-sm' : 'h-11 px-4 text-sm'} ${className}`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="text-green-700">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.6.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.1 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.900 11.900 0 0 0 4.600 4c1.700.7 2.400.8 3.200.7a2.700 2.700 0 0 0 1.800-1.300 2.200 2.200 0 0 0 .2-1.300c-.1-.1-.3-.2-.6-.3z" />
      </svg>
      {label}
    </a>
  );
}
