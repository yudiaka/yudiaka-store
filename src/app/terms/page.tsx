import type { Metadata } from 'next';
import { TERMS } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';

export const metadata: Metadata = {
  title: TERMS.title,
  description: TERMS.description,
  alternates: { canonical: '/terms' },
};

export default function Page() {
  return <LegalPage doc={TERMS} />;
}
