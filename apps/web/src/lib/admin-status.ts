import type { TranslationKey } from '@/lib/i18n';

export type Tone = 'green' | 'amber' | 'blue' | 'red' | 'gray';
export type StatusKind = 'order' | 'payment' | 'booking' | 'listing' | 'wholesale';

/** Label key and colour for every status the staff screens show. */
export const STATUS: Record<StatusKind, Record<string, { label: TranslationKey; tone: Tone }>> = {
  order: {
    PENDING_PAYMENT: { label: 'stOrder_PENDING_PAYMENT', tone: 'amber' },
    PAID: { label: 'stOrder_PAID', tone: 'green' },
    PROCESSING: { label: 'stOrder_PROCESSING', tone: 'blue' },
    READY_FOR_PICKUP: { label: 'stOrder_READY_FOR_PICKUP', tone: 'blue' },
    SHIPPED: { label: 'stOrder_SHIPPED', tone: 'blue' },
    DELIVERED: { label: 'stOrder_DELIVERED', tone: 'green' },
    CANCELLED: { label: 'stOrder_CANCELLED', tone: 'red' },
    REFUNDED: { label: 'stOrder_REFUNDED', tone: 'gray' },
    CONFIRMED: { label: 'stOrder_CONFIRMED', tone: 'blue' },
    COMPLETED: { label: 'stOrder_COMPLETED', tone: 'green' },
    RETURNED: { label: 'stOrder_RETURNED', tone: 'gray' },
  },
  payment: {
    PENDING: { label: 'stPay_PENDING', tone: 'amber' },
    PAID: { label: 'stPay_PAID', tone: 'green' },
    FAILED: { label: 'stPay_FAILED', tone: 'red' },
    CANCELLED: { label: 'stPay_CANCELLED', tone: 'red' },
    REFUNDED: { label: 'stPay_REFUNDED', tone: 'gray' },
  },
  booking: {
    PENDING_CONFIRMATION: { label: 'stBk_PENDING_CONFIRMATION', tone: 'amber' },
    CONFIRMED: { label: 'stBk_CONFIRMED', tone: 'blue' },
    RESCHEDULED: { label: 'stBk_RESCHEDULED', tone: 'amber' },
    COMPLETED: { label: 'stBk_COMPLETED', tone: 'green' },
    CANCELLED: { label: 'stBk_CANCELLED', tone: 'red' },
    REJECTED: { label: 'stBk_REJECTED', tone: 'red' },
  },
  listing: {
    PENDING_REVIEW: { label: 'stLs_PENDING_REVIEW', tone: 'amber' },
    APPROVED: { label: 'stLs_APPROVED', tone: 'blue' },
    REJECTED: { label: 'stLs_REJECTED', tone: 'red' },
    PUBLISHED: { label: 'stLs_PUBLISHED', tone: 'green' },
    SOLD: { label: 'stLs_SOLD', tone: 'gray' },
    EXPIRED: { label: 'stLs_EXPIRED', tone: 'gray' },
  },
  wholesale: {
    NEW: { label: 'stWs_NEW', tone: 'amber' },
    CONTACTED: { label: 'stWs_CONTACTED', tone: 'blue' },
    QUOTATION_SENT: { label: 'stWs_QUOTATION_SENT', tone: 'blue' },
    NEGOTIATION: { label: 'stWs_NEGOTIATION', tone: 'blue' },
    APPROVED: { label: 'stWs_APPROVED', tone: 'green' },
    REJECTED: { label: 'stWs_REJECTED', tone: 'red' },
    CLOSED: { label: 'stWs_CLOSED', tone: 'gray' },
  },
};

export const statusInfo = (kind: StatusKind, status: string) => STATUS[kind][status] ?? { label: status as TranslationKey, tone: 'gray' as Tone };
