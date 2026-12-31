/**
 * The public address of the website, used wherever a full link is needed: share links, the sitemap, and the
 * preview image and canonical address of a page. Set NEXT_PUBLIC_SITE_URL to the real domain before going live
 * (for example https://seven-motors.example); `npm run dev:lan` sets it to the phone address.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, '');

/** The address of one car listing's own page. */
export const listingUrl = (id: string) => `${SITE_URL}/marketplace/${id}`;

/** The address of one part's own page. */
export const partUrl = (id: string) => `${SITE_URL}/parts/${id}`;

/** The address of one vehicle model's own page. */
export const vehicleUrl = (id: string) => `${SITE_URL}/vehicles/${id}`;

/** The public tracking page with the order number filled in (the customer still types the phone to see anything). */
export const trackUrl = (orderNumber: string) => `${SITE_URL}/track?n=${encodeURIComponent(orderNumber)}`;

/** The tracking page opened on a service booking (the customer still has to type the phone, so the link alone shows nothing). */
export const bookingTrackUrl = (bookingRef: string) => `${SITE_URL}/track?b=${encodeURIComponent(bookingRef)}`;

/** The service booking page, for messages staff send. */
export const bookingPageUrl = () => `${SITE_URL}/booking`;
