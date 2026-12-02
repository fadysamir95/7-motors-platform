import { siteConfig } from '@/lib/site-config';

/**
 * The business WhatsApp number as wa.me wants it: digits only, with the country code. A number written the Egyptian
 * way (01012345678) becomes 201012345678. Returns null when no number is configured, so callers hide the button
 * instead of linking to nothing.
 */
export function businessWhatsApp(): string | null {
  const raw = siteConfig.whatsapp ?? siteConfig.phone;
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('00')) digits = digits.replace(/^00/, '');
  else if (digits.startsWith('0')) digits = `20${digits.slice(1)}`;
  return digits.length >= 8 ? digits : null;
}

/** A WhatsApp link with the message already typed (properly encoded). Without a number it opens the contact picker, for sharing. */
export function whatsappLink(message: string, number?: string | null): string {
  return `https://wa.me/${number ?? ''}?text=${encodeURIComponent(message)}`;
}
