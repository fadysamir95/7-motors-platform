'use client';
import { useRef, useState } from 'react';
import { apiDelete, apiPut } from '@/lib/api';
import { CONFIRMATION_PLACEHOLDERS, confirmationMessage } from '@/lib/booking-messages';
import { ORDER_PLACEHOLDERS, fillOrderTemplate } from '@/lib/order-messages';
import { SELLER_PLACEHOLDERS, fillSellerTemplate } from '@/lib/listing-messages';
import { DONE_PLACEHOLDERS, fillDoneTemplate } from '@/lib/done-messages';
import { CONTRACT_PLACEHOLDERS, fillContractTemplate } from '@/lib/contract-messages';
import { showToast } from '@/lib/toast';
import { announceTemplate, TEMPLATE_PATH, useConfirmationTemplate, type ConfirmationTemplate, type TemplateKind } from '@/lib/use-confirmation-template';
import { useLocale } from '@/components/LocaleProvider';
import Modal from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import CarLoader from '@/components/ui/CarLoader';

const SAMPLE = { fullName: 'محمد أحمد', date: '2026-01-15', startTime: '11:00' };
const ORDER_SAMPLE = { orderNumber: 'ORD-1001', fulfillmentMethod: 'PICKUP' as const, subtotal: 450, total: 450, items: [{ quantity: 1, name: 'فلتر زيت' }] };

const KINDS = {
  booking: { title: 'bkcDialogTitle', hint: 'bkcHint', placeholders: CONFIRMATION_PLACEHOLDERS, preview: (text: string) => confirmationMessage(text, SAMPLE, ['تغيير زيت']) },
  order: { title: 'ocDialogTitle', hint: 'ocHint', placeholders: ORDER_PLACEHOLDERS, preview: (text: string) => fillOrderTemplate(text, ORDER_SAMPLE, { customerName: SAMPLE.fullName, trackUrl: 'https://…/track?n=ORD-1001', money: (v) => `${v} ج.م` }) },
  seller: { title: 'smDialogTitle', hint: 'smHint', placeholders: SELLER_PLACEHOLDERS, preview: (text: string) => fillSellerTemplate(text, { sellerName: SAMPLE.fullName, modelName: 'Logan', year: 2020, price: 450000 }, (v) => `${v} ج.م`) },
  done: { title: 'mtDoneTitle', hint: 'mtDoneHint', placeholders: DONE_PLACEHOLDERS, preview: (text: string) => fillDoneTemplate(text, { fullName: SAMPLE.fullName, date: SAMPLE.date, model: 'Logan', year: 2020 }, ['تغيير زيت']) },
  contract: { title: 'mtContractTitle', hint: 'mtContractHint', placeholders: CONTRACT_PLACEHOLDERS, preview: (text: string) => fillContractTemplate(text, { contactPerson: SAMPLE.fullName, businessName: 'النيل للنقل', cars: 12 }) },
} as const;

/** Edit a saved WhatsApp text: placeholders are inserted with a click and a live preview shows the result. Mount only while open. */
export default function ConfirmationTemplateDialog({ onClose, kind = 'booking' }: { onClose: () => void; kind?: TemplateKind }) {
  const { t } = useLocale();
  const { value, failed, retry } = useConfirmationTemplate(kind);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const text = draft ?? value?.template ?? '';
  const tooShort = text.trim().length < 10;

  const insert = (token: string) => {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setDraft(text.slice(0, start) + token + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const send = async (run: () => Promise<ConfirmationTemplate>, done: 'bkcSaved' | 'bkcReset') => {
    if (busy) return;
    setBusy(true);
    try {
      announceTemplate(kind, await run());
      showToast({ message: t(done) });
      onClose();
    } catch {
      showToast({ message: t('bkcSaveFailed'), tone: 'error' });
      setBusy(false);
    }
  };

  return (
    <Modal title={t(KINDS[kind].title)} size="lg" onClose={onClose}>
      {failed ? (
        <div className="space-y-3 px-6 py-10 text-center">
          <p role="alert" className="font-semibold text-red-800">{t('admLoadError')}</p>
          <Button variant="outline" onClick={retry}>{t('bkcRetry')}</Button>
        </div>
      ) : !value ? (
        <div className="grid place-items-center py-16"><CarLoader label={t('loadingLabel')} /></div>
      ) : (
        <div className="space-y-4 px-6 py-5">
          <p className="text-sm text-muted">{t(KINDS[kind].hint)}</p>
          <div className="flex flex-wrap gap-2" aria-label={t('bkcInsert')}>
            {KINDS[kind].placeholders.map((p) => (
              <button key={p} type="button" onClick={() => insert(p)} className="rounded-full border border-border bg-card px-3 py-1.5 text-sm font-bold text-brand-ink hover:bg-brand-ink/5 focus-visible:outline-2 focus-visible:outline-brand-ink">{p}</button>
            ))}
          </div>
          <div>
            <label htmlFor="bkc-text" className="text-sm font-bold text-brand-ink">{t('bkcText')}</label>
            <textarea ref={area} id="bkc-text" rows={7} maxLength={1000} value={text} onChange={(e) => setDraft(e.target.value)} aria-invalid={tooShort} className="mt-1.5 w-full rounded-xl border border-border bg-card px-3.5 py-2.5 text-base text-brand-ink focus:border-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-lime-dark/40" />
          </div>
          <div>
            <p className="text-sm font-bold text-brand-ink">{t('bkcPreview')}</p>
            <p className="mt-1.5 whitespace-pre-line rounded-xl bg-green-50 px-4 py-3 text-sm text-brand-ink" dir="rtl">{KINDS[kind].preview(text)}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <Button variant="outline" disabled={busy || value.isDefault} onClick={() => void send(() => apiDelete<ConfirmationTemplate>(TEMPLATE_PATH[kind]), 'bkcReset')}>{t('bkcResetBtn')}</Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose}>{t('admCancel')}</Button>
              <Button disabled={busy || tooShort} onClick={() => void send(() => apiPut<ConfirmationTemplate>(TEMPLATE_PATH[kind], { template: text.trim() }), 'bkcSaved')}>{t('bkcSave')}</Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
