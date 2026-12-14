import type { Metadata } from 'next';
import { SHIPPING_RETURNS } from '@/ui/legal/legal-content';
import { SHIPPING_RETURNS_EN } from '@/ui/legal/legal-content-en';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/shipping-returns');
  return locale === 'en'
    ? { title: SHIPPING_RETURNS_EN.title, description: SHIPPING_RETURNS_EN.description, alternates }
    : { title: SHIPPING_RETURNS.title, description: SHIPPING_RETURNS.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={SHIPPING_RETURNS} englishDoc={SHIPPING_RETURNS_EN} />;
}
