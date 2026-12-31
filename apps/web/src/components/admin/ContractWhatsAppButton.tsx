'use client';
import { fillContractTemplate } from '@/lib/contract-messages';
import { whatsappNumber } from '@/lib/order-messages';
import { useConfirmationTemplate } from '@/lib/use-confirmation-template';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import { Button, ButtonLink } from '@/components/ui/Button';

/** Opens WhatsApp on the company's WhatsApp number with the saved confirmation text. Staff press send; the site sends nothing. */
export default function ContractWhatsAppButton({ request }: { request: { contactPerson: string; businessName: string; phone: string; whatsapp?: string | null; items: { quantity: number }[] } }) {
  const { t } = useLocale();
  const { value, failed, retry } = useConfirmationTemplate('contract');
  const number = whatsappNumber(request.whatsapp) ?? whatsappNumber(request.phone);

  if (!number) return <span className="text-xs font-semibold text-amber-800">{t('bkcNoPhone')}</span>;
  if (failed) return <Button variant="outline" size="sm" onClick={retry}>{t('bkcRetry')}</Button>;
  if (!value) return <Button variant="outline" size="sm" disabled>{t('mtContractBtn')}</Button>;
  const message = fillContractTemplate(value.template, { contactPerson: request.contactPerson, businessName: request.businessName, cars: request.items[0]?.quantity ?? 0 });
  return (
    <ButtonLink variant="outline" size="sm" href={whatsappLink(message, number)} target="_blank" rel="noopener noreferrer">
      {t('mtContractBtn')}
    </ButtonLink>
  );
}
