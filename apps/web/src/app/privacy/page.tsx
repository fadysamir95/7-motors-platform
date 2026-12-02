import type { Metadata } from 'next';
import LegalPage from '@/components/LegalPage';

export const metadata: Metadata = { title: 'سياسة الخصوصية | Privacy Policy' };

export default function PrivacyPage() {
  return <LegalPage title="privacyTitle" sections={['privacyS1', 'privacyS2', 'privacyS3', 'privacyS4', 'privacyS5']} />;
}
