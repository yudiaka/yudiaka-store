import { getRequestLocale } from '@/core/lib/request-locale';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';
import { localePath } from '@/core/lib/locale-path';
import { locales, defaultLocale } from '@/i18n';

/**
 * Canonical + hreflang for a page that lives at the same path in every language
 * (Hebrew at `/path`, English at `/en/path`). SERVER ONLY.
 */
export async function localizedAlternates(path: string) {
  const [locale, baseUrl] = await Promise.all([getRequestLocale(), getCanonicalSiteUrl()]);
  const languages: Record<string, string> = {};
  for (const loc of locales) languages[loc] = `${baseUrl}${localePath(loc, path)}`;
  languages['x-default'] = `${baseUrl}${localePath(defaultLocale, path)}`;
  return { locale, alternates: { canonical: localePath(locale, path), languages } };
}
