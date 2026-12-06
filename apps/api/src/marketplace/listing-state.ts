import { CarListingStatus } from '@prisma/client';

/**
 * Which statuses a listing may be in when a moderator moves it to a given status (the same moves the staff page offers).
 * "Sold" and "expired" are not dead ends: a listing marked sold by mistake goes back to published, and an expired one
 * can be published again. A listing that was never reviewed (PENDING_REVIEW) cannot be a target: it is where one starts.
 */
export const LISTING_MOVES_FROM: Record<CarListingStatus, readonly CarListingStatus[]> = {
  PENDING_REVIEW: [],
  APPROVED: ['PENDING_REVIEW', 'REJECTED'],
  PUBLISHED: ['APPROVED', 'REJECTED', 'SOLD', 'EXPIRED'],
  REJECTED: ['PENDING_REVIEW', 'APPROVED', 'PUBLISHED'],
  SOLD: ['PUBLISHED'],
  EXPIRED: ['PUBLISHED'],
};
