import type { Metadata } from 'next';
import { SHIPPING_RETURNS } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/shipping-returns');
  return locale === 'en'
    ? {
        title: 'Shipping and returns',
        description: 'Delivery times, self-pickup, cancellations and returns at Yehudale Yudiaka.',
        alternates,
      }
    : { title: SHIPPING_RETURNS.title, description: SHIPPING_RETURNS.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={SHIPPING_RETURNS} englishTitle="Shipping and returns" />;
}
