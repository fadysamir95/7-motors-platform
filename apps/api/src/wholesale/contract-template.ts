/**
 * The WhatsApp text staff send to confirm a maintenance-contract request. It is saved (SystemSetting) so staff can change
 * it; the words in braces are replaced by the browser with the request's own details when the button is pressed.
 */
export const CONTRACT_TEMPLATE_KEY = 'maintenanceContractTemplate';

export const DEFAULT_CONTRACT_TEMPLATE = [
  'أهلًا {الاسم}،',
  'استلمنا طلب عقد صيانة لشركة {الشركة} من 7 Motors.',
  'عدد السيارات: {عدد السيارات}',
  'هنتواصل معاكم لتأكيد التفاصيل وتحديد ميعاد المقابلة.',
].join('\n');
