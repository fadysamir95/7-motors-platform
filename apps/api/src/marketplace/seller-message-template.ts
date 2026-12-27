/**
 * The WhatsApp text staff send to a customer who offered a car for sale. It is saved (SystemSetting) so staff can change it;
 * the words in braces are replaced by the browser with the listing's own details when the button is pressed.
 */
export const SELLER_MESSAGE_TEMPLATE_KEY = 'sellerMessageTemplate';

export const DEFAULT_SELLER_MESSAGE_TEMPLATE = [
  'أهلًا {الاسم}،',
  'استلمنا طلب عرض سيارتك {السيارة} {السنة} على 7 Motors.',
  'السعر المطلوب: {السعر}',
  'هنراجع الإعلان وهنتواصل معك قريبًا.',
].join('\n');
