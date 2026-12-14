import type { Metadata } from 'next';
import { TERMS } from '@/ui/legal/legal-content';
import { TERMS_EN } from '@/ui/legal/legal-content-en';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/terms');
  return locale === 'en'
    ? { title: TERMS_EN.title, description: TERMS_EN.description, alternates }
    : { title: TERMS.title, description: TERMS.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={TERMS} englishDoc={TERMS_EN} />;
}
