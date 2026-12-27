/**
 * The WhatsApp text staff send to confirm a service booking. It is saved (SystemSetting) so staff can change it; the words in
 * braces are replaced by the browser with the booking's own details when the button is pressed.
 */
export const CONFIRMATION_TEMPLATE_KEY = 'bookingConfirmationTemplate';
export const CONFIRMATION_PLACEHOLDERS = ['{الاسم}', '{الخدمة}', '{اليوم}', '{الساعة}'] as const;

export const DEFAULT_CONFIRMATION_TEMPLATE = [
  'أهلًا {الاسم}،',
  'تأكيد حجزك في 7 Motors.',
  'الخدمة: {الخدمة}',
  'اليوم: {اليوم}',
  'الساعة: {الساعة}',
  'لو حابب تغيّر الميعاد رد على الرسالة دي.',
].join('\n');
