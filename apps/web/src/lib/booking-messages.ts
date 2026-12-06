/**
 * The ready-to-send WhatsApp reminder for a booking (staff review it and press send; the site sends nothing). A pure
 * function: the caller passes the tracking link and the already-picked service names, so nothing here imports the app.
 * It carries only what the customer already knows plus the tracking link: never staff notes, plate, VIN or staff names.
 */
export type ReminderBooking = { fullName: string; date: string; startTime: string };

export function reminderMessage(b: ReminderBooking, opts: { services: string[]; trackUrl: string }): string {
  const name = b.fullName.trim();
  const day = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(b.date));
  const services = opts.services.filter(Boolean);
  return [
    name ? `أهلًا ${name}،` : 'أهلًا،',
    `تذكير بموعد صيانتك في 7 MOTORS غدًا ${day} الساعة ${b.startTime}${services.length ? ` (${services.join('، ')})` : ''}.`,
    'لو الموعد مناسب ردّ علينا بكلمة "تمام"، ولو محتاج تغيّره كلّمنا.',
    `تابع حجزك: ${opts.trackUrl}`,
  ].join('\n');
}
