/** Settings of the 7 MOTORS branded part image (the API draws it on the brand template; see apps/api/src/catalog/branded). */
export const ICON_KEYS = ['shieldCheck', 'shieldBolt', 'battery', 'wrench', 'gear', 'truck', 'star', 'clock', 'checkCircle', 'droplet', 'bolt'] as const;
export type IconKey = (typeof ICON_KEYS)[number];
export type BrandedFeature = { icon: IconKey; label: string };

export type BrandedConfig = {
  nameAr: string;
  nameEn?: string;
  features: BrandedFeature[];
  scale: number;
  offsetX: number;
  offsetY: number;
  removeBackground: boolean;
};

export const MAX_FEATURES = 4;
export const SCALE_MIN = 0.3;
export const SCALE_MAX = 2;
export const OFFSET_LIMIT = 400;

/** The four features printed in the template; used by the API when a part has none of its own. */
export const DEFAULT_FEATURES: BrandedFeature[] = [
  { icon: 'shieldCheck', label: 'جودة عالية وموثوقة' },
  { icon: 'wrench', label: 'خالية من الصيانة' },
  { icon: 'battery', label: 'أداء ثابت وطويل العمر' },
  { icon: 'shieldBolt', label: 'قدرة تشغيل قوية' },
];

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Only a photo this site stored for a part can be the original (the API refuses anything else). */
export const isPartUpload = (url: string) => /^\/uploads\/parts\/[0-9a-f-]{36}\.(png|jpg|webp)$/.test(url);
