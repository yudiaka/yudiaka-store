import type { Metadata } from 'next';
import { PRIVACY } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';

export const metadata: Metadata = {
  title: PRIVACY.title,
  description: PRIVACY.description,
  alternates: { canonical: '/privacy' },
};

export default function Page() {
  return <LegalPage doc={PRIVACY} />;
}
