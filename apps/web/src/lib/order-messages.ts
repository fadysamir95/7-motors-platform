/**
 * Ready-to-send WhatsApp texts for the customer of an order (staff review them and press send; the site sends nothing).
 * Pure functions: the caller passes how to format money and how to name an item, so this file imports nothing and can
 * be checked on its own. Texts are in Arabic (the shop's customers); they never carry staff notes, staff names or
 * payment details, only what the customer already knows plus the tracking link.
 */
export type MessageKind = 'confirmed' | 'shippingSet' | 'shipped' | 'cancelled';

export type MessageOrder = {
  orderNumber: string;
  status: string;
  fulfillmentMethod: 'PICKUP' | 'DELIVERY';
  shippingPending?: boolean;
  subtotal: string | number;
  shippingFee: string | number;
  total: string | number;
  items: { quantity: number; name: string }[];
};

const BRAND = '7 MOTORS';
const OPEN = ['CONFIRMED', 'PENDING_PAYMENT'];
const SHIPPED = ['SHIPPED', 'DELIVERED', 'COMPLETED'];

/** The messages that make sense for the order's current state (a returned order gets none). */
export function messageKinds(order: Pick<MessageOrder, 'status' | 'fulfillmentMethod' | 'shippingPending'>): MessageKind[] {
  if (OPEN.includes(order.status)) {
    return order.fulfillmentMethod === 'DELIVERY' && !order.shippingPending ? ['confirmed', 'shippingSet'] : ['confirmed'];
  }
  if (SHIPPED.includes(order.status)) return ['shipped'];
  if (order.status === 'CANCELLED') return ['cancelled'];
  return [];
}

/** An Egyptian mobile number (01012345678 and the usual written forms) as wa.me wants it (201012345678), or null. */
export function whatsappNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  const eastern = '۰۱۲۳۴۵۶۷۸۹';
  let digits = '';
  for (const ch of raw) {
    const a = arabic.indexOf(ch);
    const b = eastern.indexOf(ch);
    if (a >= 0) digits += String(a);
    else if (b >= 0) digits += String(b);
    else if (ch >= '0' && ch <= '9') digits += ch;
    else if (!/[\s+\-().]/.test(ch)) return null;
  }
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  return /^1[0125]\d{8}$/.test(digits) ? `20${digits}` : null;
}

export function orderMessage(kind: MessageKind, order: MessageOrder, opts: { customerName?: string; trackUrl: string; money: (v: string | number) => string }): string {
  const hello = opts.customerName?.trim() ? `أهلًا ${opts.customerName.trim()}،` : 'أهلًا،';
  const no = order.orderNumber;
  const delivery = order.fulfillmentMethod === 'DELIVERY';
  const lines: string[] = [];

  if (kind === 'confirmed') {
    lines.push(`${hello} تم تأكيد طلبك رقم ${no} من ${BRAND}.`, '', 'المنتجات:');
    for (const i of order.items) lines.push(`- ${i.name} × ${i.quantity}`);
    lines.push('', `${delivery ? 'إجمالي المنتجات' : 'الإجمالي'}: ${opts.money(order.subtotal)}`);
    if (delivery) {
      if (order.shippingPending) lines.push('سعر الشحن تحدده شركة الشحن وسنبلغك به قبل تأكيد المبلغ النهائي.');
      else lines.push(`الشحن: ${opts.money(order.shippingFee)}`, `الإجمالي: ${opts.money(order.total)}`);
    }
    lines.push('', `تتبع طلبك: ${opts.trackUrl}`);
  } else if (kind === 'shippingSet') {
    lines.push(`${hello} تم تحديد سعر الشحن لطلبك رقم ${no}.`, `الشحن: ${opts.money(order.shippingFee)}`, `الإجمالي النهائي: ${opts.money(order.total)}`, '', 'برجاء تأكيد المبلغ بالرد على هذه الرسالة.');
  } else if (kind === 'shipped') {
    lines.push(`${hello} تم شحن طلبك رقم ${no}.`, '', `تتبع طلبك: ${opts.trackUrl}`);
  } else {
    lines.push(`${hello} تم إلغاء طلبك رقم ${no}.`, '', 'لو عندك أي استفسار رد علينا على هذه الرسالة.');
  }
  return lines.join('\n');
}
