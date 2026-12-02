import type { Locale } from '@/lib/i18n';

type Country = { code: string; en: string; ar: string; /** Arabic nationality adjective shown on the card (فرنسي, ياباني, …). */ adj: string; aliases?: string[] };

/** Countries that spare parts usually come from. The product stores free text, so anything not listed is shown as typed (no flag). */
const COUNTRIES: Country[] = [
  { code: 'EG', en: 'Egypt', ar: 'مصر', adj: 'مصري' },
  { code: 'DE', en: 'Germany', ar: 'ألمانيا', adj: 'ألماني', aliases: ['المانيا'] },
  { code: 'FR', en: 'France', ar: 'فرنسا', adj: 'فرنسي' },
  { code: 'TR', en: 'Turkey', ar: 'تركيا', adj: 'تركي', aliases: ['turkiye', 'türkiye'] },
  { code: 'CN', en: 'China', ar: 'الصين', adj: 'صيني' },
  { code: 'JP', en: 'Japan', ar: 'اليابان', adj: 'ياباني' },
  { code: 'KR', en: 'South Korea', ar: 'كوريا الجنوبية', adj: 'كوري', aliases: ['korea', 'كوريا'] },
  { code: 'IT', en: 'Italy', ar: 'إيطاليا', adj: 'إيطالي', aliases: ['ايطاليا'] },
  { code: 'ES', en: 'Spain', ar: 'إسبانيا', adj: 'إسباني', aliases: ['اسبانيا'] },
  { code: 'RO', en: 'Romania', ar: 'رومانيا', adj: 'روماني' },
  { code: 'PL', en: 'Poland', ar: 'بولندا', adj: 'بولندي' },
  { code: 'CZ', en: 'Czech Republic', ar: 'التشيك', adj: 'تشيكي', aliases: ['czechia'] },
  { code: 'HU', en: 'Hungary', ar: 'المجر', adj: 'مجري' },
  { code: 'GB', en: 'United Kingdom', ar: 'المملكة المتحدة', adj: 'بريطاني', aliases: ['uk', 'england', 'britain', 'بريطانيا', 'انجلترا'] },
  { code: 'US', en: 'United States', ar: 'الولايات المتحدة', adj: 'أمريكي', aliases: ['usa', 'america', 'أمريكا', 'امريكا'] },
  { code: 'IN', en: 'India', ar: 'الهند', adj: 'هندي' },
  { code: 'TW', en: 'Taiwan', ar: 'تايوان', adj: 'تايواني' },
  { code: 'TH', en: 'Thailand', ar: 'تايلاند', adj: 'تايلندي' },
  { code: 'MA', en: 'Morocco', ar: 'المغرب', adj: 'مغربي' },
  { code: 'SA', en: 'Saudi Arabia', ar: 'السعودية', adj: 'سعودي' },
  { code: 'AE', en: 'United Arab Emirates', ar: 'الإمارات', adj: 'إماراتي', aliases: ['uae', 'الامارات'] },
  { code: 'PT', en: 'Portugal', ar: 'البرتغال', adj: 'برتغالي' },
  { code: 'SE', en: 'Sweden', ar: 'السويد', adj: 'سويدي' },
  { code: 'BR', en: 'Brazil', ar: 'البرازيل', adj: 'برازيلي' },
  { code: 'RU', en: 'Russia', ar: 'روسيا', adj: 'روسي' },
  { code: 'SK', en: 'Slovakia', ar: 'سلوفاكيا', adj: 'سلوفاكي' },
  { code: 'SI', en: 'Slovenia', ar: 'سلوفينيا', adj: 'سلوفيني' },
  { code: 'AT', en: 'Austria', ar: 'النمسا', adj: 'نمساوي' },
  { code: 'BE', en: 'Belgium', ar: 'بلجيكا', adj: 'بلجيكي' },
  { code: 'NL', en: 'Netherlands', ar: 'هولندا', adj: 'هولندي' },
];

const fold = (s: string) => s.trim().toLowerCase().replace(/[\u064B-\u065F]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

const INDEX = new Map<string, Country>();
for (const c of COUNTRIES) for (const k of [c.code, c.en, c.ar, c.adj, ...(c.aliases ?? [])]) INDEX.set(fold(k), c);

/** The flag emoji for a two-letter country code (regional indicator pair). */
const flagOf = (code: string) => String.fromCodePoint(...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));

/** The stored text resolved to a flag and a name in the page language; unknown text comes back unchanged without a flag. */
export function describeOrigin(stored: string, locale: Locale): { name: string; flag: string | null; known: boolean } {
  const c = INDEX.get(fold(stored));
  return c ? { name: locale === 'ar' ? c.adj : c.en, flag: flagOf(c.code), known: true } : { name: stored.trim(), flag: null, known: false };
}
