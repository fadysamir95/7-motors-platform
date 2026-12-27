'use client';
import { formatDateTime } from '@/lib/format';
import { useLocale } from '@/components/LocaleProvider';

/** A small green mark: staff opened the confirmation message on WhatsApp (who and when are in the tooltip). */
export default function WhatsAppConfirmedBadge({ at, by, showPending = false }: { at?: string | null; by?: string | null; showPending?: boolean }) {
  const { t, locale } = useLocale();
  if (!at) {
    // Not confirmed yet: shown only where the screen asks for it (the open orders list).
    return showPending ? <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900"><span aria-hidden="true">!</span>{t('wacPending')}</span> : null;
  }
  const title = [by, formatDateTime(at, locale)].filter(Boolean).join(' · ');
  return (
    <span title={title} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-green-100 px-2.5 py-1 text-xs font-bold text-green-900">
      <span aria-hidden="true">✓</span>{t('wacBadge')}
    </span>
  );
}
