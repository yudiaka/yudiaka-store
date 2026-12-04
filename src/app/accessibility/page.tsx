import type { Metadata } from 'next';
import { ACCESSIBILITY } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';

export const metadata: Metadata = {
  title: ACCESSIBILITY.title,
  description: ACCESSIBILITY.description,
  alternates: { canonical: '/accessibility' },
};

export default function Page() {
  return <LegalPage doc={ACCESSIBILITY} />;
}
