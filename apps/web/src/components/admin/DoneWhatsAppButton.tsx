'use client';
import { fillDoneTemplate } from '@/lib/done-messages';
import { whatsappNumber } from '@/lib/order-messages';
import { useConfirmationTemplate } from '@/lib/use-confirmation-template';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import { Button, ButtonLink } from '@/components/ui/Button';

type Props = {
  booking: { fullName: string; phone: string; date: string; vehicleYear?: number | null; model?: { name: string } | null };
  services: string[];
  size?: 'sm' | 'md';
};

/** Opens WhatsApp with the saved "service done" text for this booking. Staff review it and press send; the site sends nothing. */
export default function DoneWhatsAppButton({ booking, services, size = 'md' }: Props) {
  const { t } = useLocale();
  const { value, failed, retry } = useConfirmationTemplate('done');
  const number = whatsappNumber(booking.phone);

  if (!number) return <span className="text-xs font-semibold text-amber-800">{t('bkcNoPhone')}</span>;
  if (failed) return <Button variant="outline" size={size} onClick={retry}>{t('bkcRetry')}</Button>;
  if (!value) return <Button variant="outline" size={size} disabled>{t('mtDoneBtn')}</Button>;
  const message = fillDoneTemplate(value.template, { fullName: booking.fullName, date: booking.date, model: booking.model?.name, year: booking.vehicleYear }, services);
  return (
    <ButtonLink variant="outline" size={size} href={whatsappLink(message, number)} target="_blank" rel="noopener noreferrer">
      {t('mtDoneBtn')}
    </ButtonLink>
  );
}
