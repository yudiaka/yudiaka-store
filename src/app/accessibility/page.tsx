import type { Metadata } from 'next';
import { ACCESSIBILITY } from '@/ui/legal/legal-content';
import { ACCESSIBILITY_EN } from '@/ui/legal/legal-content-en';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/accessibility');
  return locale === 'en'
    ? { title: ACCESSIBILITY_EN.title, description: ACCESSIBILITY_EN.description, alternates }
    : { title: ACCESSIBILITY.title, description: ACCESSIBILITY.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={ACCESSIBILITY} englishDoc={ACCESSIBILITY_EN} />;
}
