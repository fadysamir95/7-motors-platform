import { CarListingStatus } from '@prisma/client';

/**
 * Which statuses a listing may be in when a moderator moves it to a given status (the same moves the staff page offers).
 * "Sold" and "expired" are not dead ends: a listing marked sold by mistake goes back to published, and an expired one
 * can be published again. A listing that was never reviewed (PENDING_REVIEW) cannot be a target: it is where one starts.
 */
export const LISTING_MOVES_FROM: Record<CarListingStatus, readonly CarListingStatus[]> = {
  PENDING_REVIEW: [],
  // A published listing can be taken off the site without being sold: it goes back to APPROVED (reviewed, not public).
  APPROVED: ['PENDING_REVIEW', 'REJECTED', 'PUBLISHED'],
  PUBLISHED: ['APPROVED', 'REJECTED', 'SOLD', 'EXPIRED'],
  REJECTED: ['PENDING_REVIEW', 'APPROVED', 'PUBLISHED'],
  SOLD: ['PUBLISHED'],
  EXPIRED: ['PUBLISHED'],
};

/** How long a listing stays public: the staff pick one of these when publishing or extending. */
export const LISTING_DURATIONS = [30, 60, 90] as const;
export const DEFAULT_LISTING_DAYS = 30;

export function addDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * 86_400_000);
}

/** Start of the history note an extension writes (the staff page and undoExtension recognise it). */
export const EXTENDED_PREFIX = 'Extended by ';
