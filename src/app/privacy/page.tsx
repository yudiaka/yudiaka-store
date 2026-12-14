import type { Metadata } from 'next';
import { PRIVACY } from '@/ui/legal/legal-content';
import { PRIVACY_EN } from '@/ui/legal/legal-content-en';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/privacy');
  return locale === 'en'
    ? { title: PRIVACY_EN.title, description: PRIVACY_EN.description, alternates }
    : { title: PRIVACY.title, description: PRIVACY.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={PRIVACY} englishDoc={PRIVACY_EN} />;
}
