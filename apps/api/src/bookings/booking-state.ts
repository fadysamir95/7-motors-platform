import { BookingStatus } from '@prisma/client';

/** A booking still needs the workshop's attention while it is in one of these. */
export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = ['PENDING_CONFIRMATION', 'CONFIRMED', 'RESCHEDULED'];

/**
 * Which statuses a booking may be in when it moves to a given status. COMPLETED, CANCELLED and REJECTED are final:
 * a cancelled booking can never be completed, and a completed one can never be completed twice.
 */
export const BOOKING_MOVES_FROM: Record<BookingStatus, readonly BookingStatus[]> = {
  PENDING_CONFIRMATION: [],
  CONFIRMED: ['PENDING_CONFIRMATION', 'RESCHEDULED'],
  RESCHEDULED: ['PENDING_CONFIRMATION', 'CONFIRMED'],
  COMPLETED: ['PENDING_CONFIRMATION', 'CONFIRMED', 'RESCHEDULED'],
  CANCELLED: ['PENDING_CONFIRMATION', 'CONFIRMED', 'RESCHEDULED'],
  REJECTED: ['PENDING_CONFIRMATION'],
};

/** A cancelled or rejected booking gives its time slot back. */
export const RELEASES_SLOT = (to: BookingStatus) => to === 'CANCELLED' || to === 'REJECTED';

/**
 * The note of the history line that marks "the team opened the reminder for this booking". It is stored as a normal
 * history line (the booking's own status at that moment), so no schema change is needed; the public tracking page and the
 * completion lookups ignore lines with this note.
 */
export const REMINDER_NOTE = 'Reminder opened';
/** History line left when staff open the confirmation message on WhatsApp (hidden from the public tracking page). */
export const WHATSAPP_CONFIRM_NOTE = 'Confirmed on WhatsApp';
/**
 * History line on a customer's last completed visit: "the team opened the next-maintenance reminder". Its status is
 * COMPLETED like the booking, so every lookup of the completion time must leave lines with this note out.
 */
export const MAINTENANCE_REMINDER_NOTE = 'Maintenance reminder opened';
