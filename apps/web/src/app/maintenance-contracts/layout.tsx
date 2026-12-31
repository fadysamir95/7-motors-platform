import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'عقود صيانة سيارات الشركات | 7 MOTORS',
  description: 'اطلب عقد صيانة لسيارات شركتك مع 7 MOTORS: سجّل بيانات الشركة وعدد السيارات وسيتواصل معك فريقنا.',
  alternates: { canonical: '/maintenance-contracts' },
};

export default function MaintenanceContractsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
