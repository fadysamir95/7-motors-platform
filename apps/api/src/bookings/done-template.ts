/**
 * The WhatsApp text staff send after a service is done. It is saved (SystemSetting) so staff can change it; the words in
 * braces are replaced by the browser with the booking's own details when the button is pressed.
 */
export const DONE_TEMPLATE_KEY = 'bookingDoneTemplate';

export const DEFAULT_DONE_TEMPLATE = [
  'أهلًا {الاسم}،',
  'تمت صيانة سيارتك {السيارة} في 7 Motors يوم {اليوم}.',
  'الخدمة: {الخدمة}',
  'شكرًا لثقتك فينا، ولو عندك أي ملاحظة رد على الرسالة دي.',
].join('\n');
