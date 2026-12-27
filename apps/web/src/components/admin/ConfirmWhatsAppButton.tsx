'use client';
import { apiPost } from '@/lib/api';
import { confirmationMessage, type ReminderBooking } from '@/lib/booking-messages';
import { whatsappNumber } from '@/lib/order-messages';
import { showToast } from '@/lib/toast';
import { useConfirmationTemplate } from '@/lib/use-confirmation-template';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import { Button, ButtonLink } from '@/components/ui/Button';

/**
 * Opens WhatsApp on the customer's number with the saved confirmation text filled with this booking's details. Staff review
 * it and press send; the site sends nothing. Pressing it records once that the booking was confirmed through WhatsApp
 * (`onMarked` lets the screen show the mark).
 */
export default function ConfirmWhatsAppButton({ bookingId, booking, phone, services, size = 'md', onMarked }: { bookingId: string; booking: ReminderBooking; phone: string; services: string[]; size?: 'sm' | 'md'; onMarked?: () => void }) {
  const { t } = useLocale();
  const { value, failed, retry } = useConfirmationTemplate('booking');
  const number = whatsappNumber(phone);

  if (!number) return <span className="text-xs font-semibold text-amber-800">{t('bkcNoPhone')}</span>;
  if (failed) return <Button variant="outline" size={size} onClick={retry}>{t('bkcRetry')}</Button>;
  if (!value) return <Button variant="outline" size={size} disabled>{t('bkcBtn')}</Button>;
  return (
    <ButtonLink
      variant="outline"
      size={size}
      href={whatsappLink(confirmationMessage(value.template, booking, services), number)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => {
        apiPost(`/bookings/${bookingId}/whatsapp-confirmed`).then(() => onMarked?.()).catch(() => showToast({ message: t('wacMarkFailed'), tone: 'error' }));
      }}
    >
      {t('bkcBtn')}
    </ButtonLink>
  );
}
