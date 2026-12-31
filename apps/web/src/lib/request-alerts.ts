import type { TranslationKey } from '@/lib/i18n';

/** Every kind of request a customer can send. Each has its own page, its own sound and the roles that handle it. */
export type RequestKind = 'order' | 'booking' | 'listing' | 'wholesale' | 'contract' | 'parts' | 'stock' | 'car';

type Kind = {
  label: TranslationKey;
  href: string;
  roles: readonly string[];
  /** The tones of this kind, in order: frequency in Hz, start and length in seconds. */
  tones: readonly (readonly [number, number, number])[];
  wave: OscillatorType;
};

const ORDERS = ['SUPER_ADMIN', 'ADMIN', 'ORDER_MANAGER'];
const SERVICE = ['SUPER_ADMIN', 'ADMIN', 'SERVICE_MANAGER'];
const MARKET = ['SUPER_ADMIN', 'ADMIN', 'MARKETPLACE_MODERATOR'];
const TRADE = ['SUPER_ADMIN', 'ADMIN', 'WHOLESALE_MANAGER'];

export const REQUEST_KINDS: Record<RequestKind, Kind> = {
  // Two rising notes (the order sound staff already know).
  order: { label: 'ntfOrder', href: '/admin/orders', roles: ORDERS, wave: 'sine', tones: [[880, 0, 0.2], [1175, 0.22, 0.2]] },
  // Three rising notes, like a door chime.
  booking: { label: 'ntfBooking', href: '/admin/bookings', roles: SERVICE, wave: 'sine', tones: [[523, 0, 0.18], [659, 0.2, 0.18], [784, 0.4, 0.35]] },
  // Two low buzzes.
  listing: { label: 'ntfListing', href: '/admin/listings', roles: MARKET, wave: 'square', tones: [[330, 0, 0.18], [330, 0.28, 0.18]] },
  // Three falling notes.
  wholesale: { label: 'ntfWholesale', href: '/admin/wholesale', roles: TRADE, wave: 'triangle', tones: [[988, 0, 0.18], [784, 0.2, 0.18], [587, 0.4, 0.3]] },
  // A long fanfare: low, high, higher, held.
  contract: { label: 'ntfContract', href: '/admin/maintenance-contracts', roles: TRADE, wave: 'triangle', tones: [[523, 0, 0.14], [523, 0.16, 0.14], [1047, 0.34, 0.5]] },
  // Three short quick beeps.
  parts: { label: 'ntfParts', href: '/admin/part-requests', roles: TRADE, wave: 'square', tones: [[740, 0, 0.08], [740, 0.13, 0.08], [740, 0.26, 0.08]] },
  // One long soft note.
  stock: { label: 'ntfStock', href: '/admin/stock-alerts', roles: TRADE, wave: 'sine', tones: [[440, 0, 0.6]] },
  // High, low, high.
  car: { label: 'ntfCar', href: '/admin/car-interest', roles: TRADE, wave: 'sine', tones: [[1319, 0, 0.14], [659, 0.17, 0.14], [1319, 0.34, 0.2]] },
};

/** The `data.kind` the API puts on a WHOLESALE_REQUEST alert. */
const DATA_KIND: Record<string, RequestKind> = { wholesale: 'wholesale', 'maintenance-contract': 'contract', parts: 'parts', 'stock-alert': 'stock', 'car-interest': 'car' };

/** Which kind of customer request an alert is, or null when it is not one (low stock, system notices). */
export function requestKind(n: { type: string; data?: { kind?: string } | null }): RequestKind | null {
  if (n.type === 'ORDER_CREATED') return 'order';
  if (n.type === 'BOOKING_CREATED') return 'booking';
  if (n.type === 'CAR_LISTING_SUBMITTED') return 'listing';
  if (n.type === 'WHOLESALE_REQUEST') return DATA_KIND[n.data?.kind ?? ''] ?? 'wholesale';
  return null;
}

/** How long one kind's sound lasts, in seconds. */
export const soundLength = (kind: RequestKind) => Math.max(...REQUEST_KINDS[kind].tones.map(([, start, length]) => start + length));

/** Plays one kind's sound, starting `delay` seconds from now, on an already running audio context. */
export function playSound(ctx: AudioContext, kind: RequestKind, delay = 0) {
  const { tones, wave } = REQUEST_KINDS[kind];
  for (const [freq, at, length] of tones) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + delay + at;
    osc.type = wave;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    // Square waves sound much louder than sine waves at the same level.
    gain.gain.exponentialRampToValueAtTime(wave === 'square' ? 0.14 : 0.35, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + length + 0.02);
  }
}

export function newAudioContext(): AudioContext | null {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/** Where an alert leads: the page of its kind, narrowed to the very item it is about when the alert says which. */
export function alertHref(n: { type: string; data?: { kind?: string; orderId?: string; bookingRef?: string; listingId?: string; requestId?: string; sku?: string } | null }): string | null {
  const d = n.data;
  const at = (path: string, key?: string) => (key ? `${path}?focus=${encodeURIComponent(key)}` : path);
  const kind = requestKind(n);
  if (kind) return at(REQUEST_KINDS[kind].href, kind === 'order' ? d?.orderId : kind === 'booking' ? d?.bookingRef : kind === 'listing' ? d?.listingId : d?.requestId);
  if (n.type === 'LOW_STOCK') return d?.sku ? at('/admin/products', d.sku) : '/admin/products?lowStock=1';
  // A refund notice names its order; other system notices have nowhere to go.
  return n.type === 'SYSTEM' && d?.orderId ? at('/admin/orders', d.orderId) : null;
}
