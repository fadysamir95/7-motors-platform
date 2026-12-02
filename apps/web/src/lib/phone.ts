const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC = '۰۱۲۳۴۵۶۷۸۹';

/**
 * An Egyptian mobile number written any usual way (01012345678, +20 10 1234 5678, 0020 101 234 5678, Arabic digits)
 * as 01XXXXXXXXX, or null when it is not one (mobile prefixes 010, 011, 012, 015). The same rule as the API
 * (apps/api/src/orders/phone.ts), which is the one that decides; this only lets the form say so before sending.
 */
export function normalizeEgyptMobile(raw: string): string | null {
  let digits = '';
  for (const ch of raw) {
    const a = ARABIC_INDIC.indexOf(ch);
    const b = EASTERN_ARABIC.indexOf(ch);
    if (a >= 0) digits += String(a);
    else if (b >= 0) digits += String(b);
    else if (ch >= '0' && ch <= '9') digits += ch;
    else if (!/[\s+\-().]/.test(ch)) return null;
  }
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  return /^1[0125]\d{8}$/.test(digits) ? `0${digits}` : null;
}
