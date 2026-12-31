/** The words staff can put in the maintenance-contract message; each is replaced by the request's own detail. */
export const CONTRACT_PLACEHOLDERS = ['{الاسم}', '{الشركة}', '{عدد السيارات}'] as const;

export function fillContractTemplate(template: string, r: { contactPerson: string; businessName: string; cars: number }): string {
  const values: Record<string, string> = {
    '{الاسم}': r.contactPerson.trim() || 'العميل',
    '{الشركة}': r.businessName.trim(),
    '{عدد السيارات}': String(r.cars),
  };
  return template.replace(/\{(الاسم|الشركة|عدد السيارات)\}/g, (m) => values[m]);
}
