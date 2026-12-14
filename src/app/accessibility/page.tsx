import type { Metadata } from 'next';
import { ACCESSIBILITY } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/accessibility');
  return locale === 'en'
    ? { title: 'Accessibility statement', description: 'Yehudale Yudiaka accessibility statement and how to contact us about accessibility.', alternates }
    : { title: ACCESSIBILITY.title, description: ACCESSIBILITY.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={ACCESSIBILITY} englishTitle="Accessibility statement" />;
}
