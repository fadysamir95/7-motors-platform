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

/** The words staff can put in the confirmation text; each is replaced by the booking's own detail. */
export const CONFIRMATION_PLACEHOLDERS = ['{الاسم}', '{الخدمة}', '{اليوم}', '{الساعة}'] as const;

const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date));

/** Fills the saved confirmation text with one booking's name, services, day and hour. Nothing else about the booking is added. */
export function confirmationMessage(template: string, b: ReminderBooking, services: string[]): string {
  const values: Record<string, string> = {
    '{الاسم}': b.fullName.trim() || 'العميل',
    '{الخدمة}': services.filter(Boolean).join('، ') || '—',
    '{اليوم}': dayLabel(b.date),
    '{الساعة}': b.startTime,
  };
  return template.replace(/\{(الاسم|الخدمة|اليوم|الساعة)\}/g, (m) => values[m]);
}

/** The "time for your next maintenance" message for a customer whose last visit is some months old. */
export function maintenanceDueMessage(
  v: { fullName: string; date: string; model: string | null },
  opts: { services: string[]; bookingUrl: string },
): string {
  const name = v.fullName.trim();
  const when = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(v.date));
  const services = opts.services.filter(Boolean);
  return [
    name ? `أهلًا ${name}،` : 'أهلًا،',
    `آخر زيارة لك في 7 MOTORS كانت في ${when}${v.model ? ` بعربيتك ${v.model}` : ''}${services.length ? ` (${services.join('، ')})` : ''}.`,
    'جه وقت الصيانة الدورية عشان العربية تفضل بحالتها.',
    `احجز ميعادك من هنا: ${opts.bookingUrl}`,
  ].join('\n');
}
