'use client';
import { formatPrice } from '@/lib/format';
import { fillSellerTemplate } from '@/lib/listing-messages';
import { whatsappNumber } from '@/lib/order-messages';
import { useConfirmationTemplate } from '@/lib/use-confirmation-template';
import { whatsappLink } from '@/lib/whatsapp';
import { useLocale } from '@/components/LocaleProvider';
import { Button, ButtonLink } from '@/components/ui/Button';

type SellerListing = { sellerName?: string | null; sellerPhone?: string | null; year: number; price: string | number; model?: { name: string } | null };

/** Opens WhatsApp on the seller's number with the saved message filled with their car's details. Staff review it and press send; the site sends nothing. */
export default function SellerMessageButton({ listing }: { listing: SellerListing }) {
  const { t } = useLocale();
  const { value, failed, retry } = useConfirmationTemplate('seller');
  const number = whatsappNumber(listing.sellerPhone);
  if (!number) return null;
  if (failed) return <Button variant="outline" size="sm" onClick={retry}>{t('bkcRetry')}</Button>;
  if (!value) return <Button variant="outline" size="sm" disabled>{t('smBtn')}</Button>;
  const message = fillSellerTemplate(value.template, { sellerName: listing.sellerName, modelName: listing.model?.name, year: listing.year, price: listing.price }, (v) => formatPrice(v, 'ar'));
  return <ButtonLink variant="outline" size="sm" href={whatsappLink(message, number)} target="_blank" rel="noopener noreferrer">{t('smBtn')}</ButtonLink>;
}
