'use client';
import Modal from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useLocale } from '@/components/LocaleProvider';

/**
 * Asks the admin to confirm one action. Mount it only while the question is open. The confirm button is disabled while the
 * request runs, so a double click cannot send it twice; the caller closes the dialog when the request has finished.
 */
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  tone = 'primary',
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-5 px-6 py-5">
        <p className="text-base leading-relaxed text-brand-ink">{message}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('ordBack')}</Button>
          <Button variant={tone} onClick={onConfirm} disabled={busy}>{busy ? t('ordWorking') : confirmLabel}</Button>
        </div>
      </div>
    </Modal>
  );
}
