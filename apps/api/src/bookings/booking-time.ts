/** Booking calendar rules: the workshop's timezone, default hours, slot length and "has this slot passed". */
export const BOOKING_TIMEZONE = 'Africa/Cairo';
export const DEFAULT_OPEN_TIME = '10:00';
export const DEFAULT_CLOSE_TIME = '19:00';
export const SLOT_MINUTES = 60;

const pad = (n: number) => String(n).padStart(2, '0');

export function toHHMM(minutes: number) {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Every slot start of the day on the slot grid (the opening hours trim this list). */
export const SLOT_STARTS: string[] = Array.from({ length: Math.floor((24 * 60) / SLOT_MINUTES) }, (_, i) => toHHMM(i * SLOT_MINUTES));

export function slotEnd(start: string) {
  return toHHMM(toMinutes(start) + SLOT_MINUTES);
}

/** Slot starts that begin at or after opening and end no later than closing. */
export function slotsWithin(openTime: string, closeTime: string) {
  return SLOT_STARTS.filter((s) => toMinutes(s) >= toMinutes(openTime) && toMinutes(s) + SLOT_MINUTES <= toMinutes(closeTime));
}

/** Today's date (YYYY-MM-DD) and the minutes since midnight in the workshop's timezone. */
export function nowInBookingZone(now: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BOOKING_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** True when the slot (on `dateStr`, YYYY-MM-DD) has already started in the workshop's timezone. */
export function slotHasPassed(dateStr: string, start: string, now: Date = new Date()) {
  const n = nowInBookingZone(now);
  if (dateStr < n.date) return true;
  return dateStr === n.date && toMinutes(start) <= n.minutes;
}
