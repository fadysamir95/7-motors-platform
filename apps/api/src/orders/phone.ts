/**
 * Phone numbers are typed in many ways (010..., +2010..., 0020 10...). For comparing, only the last ten digits count:
 * that is the same number whichever prefix was typed. Returns null when there are too few digits to mean anything.
 */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-10) : null;
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC = '۰۱۲۳۴۵۶۷۸۹';

/**
 * An Egyptian mobile number written any usual way (01012345678, +20 10 1234 5678, 0020 101 234 5678, Arabic digits)
 * as its local form 01XXXXXXXXX, or null when it is not one (mobile prefixes 010, 011, 012 and 015). Spaces, dashes and
 * brackets are ignored. Used both to validate and to store, so the same number is always saved the same way.
 */
export function normalizeEgyptMobile(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let digits = '';
  for (const ch of raw) {
    const a = ARABIC_INDIC.indexOf(ch);
    const b = EASTERN_ARABIC.indexOf(ch);
    if (a >= 0) digits += String(a);
    else if (b >= 0) digits += String(b);
    else if (ch >= '0' && ch <= '9') digits += ch;
    else if (!/[\s+\-().]/.test(ch)) return null; // letters and other symbols are not part of a number
  }
  if (digits.startsWith('0020')) digits = digits.slice(4);
  else if (digits.startsWith('20') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);
  return /^1[0125]\d{8}$/.test(digits) ? `0${digits}` : null;
}
