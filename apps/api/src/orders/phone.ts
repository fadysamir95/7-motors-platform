/**
 * Phone numbers are typed in many ways (010..., +2010..., 0020 10...). For comparing, only the last ten digits count:
 * that is the same number whichever prefix was typed. Returns null when there are too few digits to mean anything.
 */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 7 ? digits.slice(-10) : null;
}
