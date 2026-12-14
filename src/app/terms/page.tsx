import type { Metadata } from 'next';
import { TERMS } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/terms');
  return locale === 'en'
    ? { title: 'Terms of use', description: 'Terms and conditions of use of the Yehudale Yudiaka website.', alternates }
    : { title: TERMS.title, description: TERMS.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={TERMS} englishTitle="Terms of use" />;
}
