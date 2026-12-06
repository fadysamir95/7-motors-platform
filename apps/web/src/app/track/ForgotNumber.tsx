'use client';
import { useLocale } from '@/components/LocaleProvider';
import { siteConfig } from '@/lib/site-config';
import { businessWhatsApp, whatsappLink } from '@/lib/whatsapp';

/**
 * "I do not know my number": the number cannot be looked up from a phone alone (anyone who knew a phone could then read
 * that person's orders), so the customer is pointed to where it was shown and to the team, who find it from the phone.
 * The contact link appears only when a business number is configured.
 */
export default function ForgotNumber({ kind }: { kind: 'order' | 'booking' }) {
  const { t } = useLocale();
  const whatsapp = businessWhatsApp();
  const phone = siteConfig.phone;
  return (
    <div className="mt-4 rounded-xl border border-border bg-card px-4 py-3 text-sm text-brand-ink/90">
      <p className="font-bold text-brand-ink">{t('trkForgotTitle')}</p>
      <p className="mt-1 text-muted">{t(kind === 'order' ? 'trkForgotOrder' : 'trkForgotBooking')}</p>
      {whatsapp || phone ? (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-bold">
          {whatsapp ? (
            <a href={whatsappLink(t(kind === 'order' ? 'trkForgotMsgOrder' : 'trkForgotMsgBooking'), whatsapp)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink">{t('trkForgotWhatsapp')}</a>
          ) : null}
          {phone ? (
            <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-ink" dir="ltr">{phone}</a>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
