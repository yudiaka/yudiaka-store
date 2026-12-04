import type { Metadata } from 'next';
import { SHIPPING_RETURNS } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';

export const metadata: Metadata = {
  title: SHIPPING_RETURNS.title,
  description: SHIPPING_RETURNS.description,
  alternates: { canonical: '/shipping-returns' },
};

export default function Page() {
  return <LegalPage doc={SHIPPING_RETURNS} />;
}
