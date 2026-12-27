/**
 * The WhatsApp text staff send to confirm an order. It is saved (SystemSetting) so staff can change it; the words in braces
 * are replaced by the browser with the order's own details when the button is pressed.
 */
export const ORDER_CONFIRMATION_TEMPLATE_KEY = 'orderConfirmationTemplate';

export const DEFAULT_ORDER_CONFIRMATION_TEMPLATE = [
  'أهلًا {الاسم}،',
  'تأكيد طلبك رقم {رقم الطلب} من 7 Motors.',
  'القطع: {القطعة}',
  'المبلغ: {المبلغ}',
  'طريقة الدفع: {طريقة الدفع}',
  '{طريقة الاستلام}',
  'تابع طلبك من هنا: {رابط التتبع}',
].join('\n');

/** History line left when staff open the confirmation message on WhatsApp (hidden from the public tracking page). */
export const ORDER_WHATSAPP_CONFIRM_NOTE = 'Confirmed on WhatsApp';
