'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';

export type ConfirmationTemplate = { template: string; isDefault: boolean; defaultTemplate: string };
/** Which saved WhatsApp text staff are using. */
export type TemplateKind = 'booking' | 'order' | 'seller' | 'done' | 'contract';

export const TEMPLATE_PATH: Record<TemplateKind, string> = {
  booking: '/bookings/confirmation-template',
  order: '/orders/confirmation-template',
  seller: '/marketplace/admin/seller-message-template',
  done: '/bookings/done-template',
  contract: '/wholesale/contract-template',
};

const CHANGED = 'confirmationTemplate:changed';
const cached: Partial<Record<TemplateKind, ConfirmationTemplate>> = {};

/** Staff announce a saved or reset template so every open button uses the new text. */
export function announceTemplate(kind: TemplateKind, value: ConfirmationTemplate) {
  cached[kind] = value;
  window.dispatchEvent(new Event(CHANGED));
}

/** The saved confirmation text (null until loaded; `failed` when it could not be read). */
export function useConfirmationTemplate(kind: TemplateKind = 'booking') {
  const [value, setValue] = useState<ConfirmationTemplate | null>(cached[kind] ?? null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    apiGet<ConfirmationTemplate>(TEMPLATE_PATH[kind])
      .then((d) => {
        cached[kind] = d;
        setValue(d);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [kind]);

  useEffect(() => {
    if (!cached[kind]) load();
    const sync = () => setValue(cached[kind] ?? null);
    window.addEventListener(CHANGED, sync);
    return () => window.removeEventListener(CHANGED, sync);
  }, [kind, load]);

  return { value, failed, retry: load };
}
