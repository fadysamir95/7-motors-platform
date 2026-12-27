import type { Locale } from '@/lib/i18n';

/** Egypt's governorates. The value is what the API stores (LISTING_GOVERNORATES in the API). */
export const GOVERNORATES: { value: string; ar: string; en: string }[] = [
  { value: 'cairo', ar: 'القاهرة', en: 'Cairo' },
  { value: 'giza', ar: 'الجيزة', en: 'Giza' },
  { value: 'alexandria', ar: 'الإسكندرية', en: 'Alexandria' },
  { value: 'qalyubia', ar: 'القليوبية', en: 'Qalyubia' },
  { value: 'port-said', ar: 'بورسعيد', en: 'Port Said' },
  { value: 'suez', ar: 'السويس', en: 'Suez' },
  { value: 'dakahlia', ar: 'الدقهلية', en: 'Dakahlia' },
  { value: 'sharqia', ar: 'الشرقية', en: 'Sharqia' },
  { value: 'gharbia', ar: 'الغربية', en: 'Gharbia' },
  { value: 'monufia', ar: 'المنوفية', en: 'Monufia' },
  { value: 'beheira', ar: 'البحيرة', en: 'Beheira' },
  { value: 'kafr-el-sheikh', ar: 'كفر الشيخ', en: 'Kafr El Sheikh' },
  { value: 'damietta', ar: 'دمياط', en: 'Damietta' },
  { value: 'ismailia', ar: 'الإسماعيلية', en: 'Ismailia' },
  { value: 'fayoum', ar: 'الفيوم', en: 'Fayoum' },
  { value: 'beni-suef', ar: 'بني سويف', en: 'Beni Suef' },
  { value: 'minya', ar: 'المنيا', en: 'Minya' },
  { value: 'assiut', ar: 'أسيوط', en: 'Assiut' },
  { value: 'sohag', ar: 'سوهاج', en: 'Sohag' },
  { value: 'qena', ar: 'قنا', en: 'Qena' },
  { value: 'luxor', ar: 'الأقصر', en: 'Luxor' },
  { value: 'aswan', ar: 'أسوان', en: 'Aswan' },
  { value: 'red-sea', ar: 'البحر الأحمر', en: 'Red Sea' },
  { value: 'new-valley', ar: 'الوادي الجديد', en: 'New Valley' },
  { value: 'matrouh', ar: 'مطروح', en: 'Matrouh' },
  { value: 'north-sinai', ar: 'شمال سيناء', en: 'North Sinai' },
  { value: 'south-sinai', ar: 'جنوب سيناء', en: 'South Sinai' },
];

/** Where a car can be seen: the traffic unit the seller typed, else (older listings) the governorate. */
export function listingPlace(l: { trafficUnit?: string | null; inspectionGovernorate?: string | null }, locale: Locale): string {
  return l.trafficUnit?.trim() || governorateName(l.inspectionGovernorate, locale);
}

export function governorateName(value: string | null | undefined, locale: Locale): string {
  const g = GOVERNORATES.find((x) => x.value === value);
  return g ? g[locale] : '';
}
