'use client';
import { apiPost } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import { fillOrderTemplate, whatsappNumber, type MessageOrder } from '@/lib/order-messages';
import { partName } from '@/lib/part-name';
import { trackUrl } from '@/lib/site-url';
import { showToast } from '@/lib/toast';
import { useConfirmationTemplate } from '@/lib/use-confirmation-template';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import { Button, ButtonLink } from '@/components/ui/Button';

export type ConfirmableOrder = Omit<MessageOrder, 'items'> & {
  id: string;
  paymentMethod?: string;
  guestName?: string | null;
  guestPhone?: string | null;
  customer?: { fullName?: string | null; phone?: string | null } | null;
  items: { quantity: number; product?: { sku: string; translations?: { locale: string; name: string }[] } | null }[];
};

/**
 * Opens WhatsApp on the customer's number with the saved order confirmation text (pickup or shipping-company wording
 * included). Staff review it and press send; the site sends nothing. Pressing it records once that the order was confirmed
 * through WhatsApp (`onMarked` lets the screen show the mark).
 */
export default function ConfirmOrderWhatsAppButton({ order, size = 'sm', onMarked }: { order: ConfirmableOrder; size?: 'sm' | 'md'; onMarked?: () => void }) {
  const { t } = useLocale();
  const { value, failed, retry } = useConfirmationTemplate('order');
  const number = whatsappNumber(order.customer?.phone || order.guestPhone);

  if (!number) return <span className="text-xs font-semibold text-amber-800">{t('bkcNoPhone')}</span>;
  if (failed) return <Button variant="outline" size={size} onClick={retry}>{t('bkcRetry')}</Button>;
  if (!value) return <Button variant="outline" size={size} disabled>{t('bkcBtn')}</Button>;
  const message = fillOrderTemplate(
    value.template,
    { ...order, items: order.items.map((i) => ({ quantity: i.quantity, name: partName(i.product?.translations, i.product?.sku ?? '') })) },
    { customerName: order.customer?.fullName || order.guestName || undefined, trackUrl: trackUrl(order.orderNumber), money: (v) => formatPrice(v, 'ar') },
  );
  return (
    <ButtonLink
      variant="outline"
      size={size}
      href={whatsappLink(message, number)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => {
        apiPost(`/orders/${order.id}/whatsapp-confirmed`).then(() => onMarked?.()).catch(() => showToast({ message: t('wacMarkFailed'), tone: 'error' }));
      }}
    >
      {t('bkcBtn')}
    </ButtonLink>
  );
}
