/**
 * Public contact details. Intentionally empty by default: the footer hides any
 * value that is not configured, so no placeholder contact data is ever shown.
 * Set these in apps/web/.env.local when the real details are available.
 */
const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export const siteConfig = {
  phone: clean(process.env.NEXT_PUBLIC_CONTACT_PHONE),
  email: clean(process.env.NEXT_PUBLIC_CONTACT_EMAIL),
  address: clean(process.env.NEXT_PUBLIC_CONTACT_ADDRESS),
  /** The business WhatsApp number (international format, e.g. 201012345678). Falls back to the phone number when not set. */
  whatsapp: clean(process.env.NEXT_PUBLIC_CONTACT_WHATSAPP),
  /** Return window in days (1-365). Empty = the store makes no return promise anywhere. */
  returnDays: (() => {
    const n = Number(clean(process.env.NEXT_PUBLIC_RETURN_DAYS));
    return Number.isInteger(n) && n >= 1 && n <= 365 ? n : undefined;
  })(),
  /** Delivery time in days, "3" or "2-4". Empty = no delivery-time promise is shown. */
  deliveryDays: (() => {
    const v = clean(process.env.NEXT_PUBLIC_DELIVERY_DAYS);
    return v && /^\d{1,2}(-\d{1,2})?$/.test(v) ? v : undefined;
  })(),
};

/** Social profiles. Temporary dummy addresses until the real accounts exist; override in apps/web/.env.local. */
export const socialLinks = {
  facebook: clean(process.env.NEXT_PUBLIC_SOCIAL_FACEBOOK) ?? 'https://www.facebook.com/7motors.example',
  instagram: clean(process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM) ?? 'https://www.instagram.com/7motors.example',
  tiktok: clean(process.env.NEXT_PUBLIC_SOCIAL_TIKTOK) ?? 'https://www.tiktok.com/@7motors.example',
};
