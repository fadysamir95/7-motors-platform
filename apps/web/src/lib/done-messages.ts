/** The words staff can put in the "service done" message; each is replaced by the booking's own detail. */
export const DONE_PLACEHOLDERS = ['{الاسم}', '{الخدمة}', '{اليوم}', '{السيارة}'] as const;

/** Fills the saved "service done" text with one booking's name, services, day and car. Nothing else is added. */
export function fillDoneTemplate(template: string, b: { fullName: string; date: string; model?: string | null; year?: number | null }, services: string[]): string {
  const values: Record<string, string> = {
    '{الاسم}': b.fullName.trim() || 'العميل',
    '{الخدمة}': services.filter(Boolean).join('، ') || 'صيانة',
    '{اليوم}': new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(b.date)),
    '{السيارة}': [b.model, b.year].filter(Boolean).join(' '),
  };
  // An empty value (no car recorded) must not leave a double space behind.
  return template.replace(/\{(الاسم|الخدمة|اليوم|السيارة)\}/g, (m) => values[m]).replace(/ {2,}/g, ' ');
}
