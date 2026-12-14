import type { Metadata } from 'next';
import { PRIVACY } from '@/ui/legal/legal-content';
import { LegalPage } from '@/ui/legal/legal-page';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { getRequestLocale } from '@/core/lib/request-locale';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, alternates } = await localizedAlternates('/privacy');
  return locale === 'en'
    ? { title: 'Privacy policy', description: 'Yehudale Yudiaka privacy policy: what information is collected, how it is used and your rights.', alternates }
    : { title: PRIVACY.title, description: PRIVACY.description, alternates };
}

export default async function Page() {
  const locale = await getRequestLocale();
  return <LegalPage locale={locale} doc={PRIVACY} englishTitle="Privacy policy" />;
}
