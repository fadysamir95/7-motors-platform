import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'الشروط والأحكام | Terms & Conditions' };

export default function TermsPage() {
  return <LegalPage title="termsTitle" sections={['termsS1', 'termsS2', 'termsS3', 'termsS4', 'termsS5']} />;
}
