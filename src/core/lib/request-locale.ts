import { headers } from 'next/headers';
import { defaultLocale, isAppLocale, type AppLocale } from '@/i18n';

/**
 * The language of the current request, as resolved by the middleware (`x-locale`).
 * SERVER ONLY. Outside a request (build time) it is the default language.
 */
export async function getRequestLocale(): Promise<AppLocale> {
  try {
    const value = (await headers()).get('x-locale');
    return isAppLocale(value) ? value : (defaultLocale as AppLocale);
  } catch {
    return defaultLocale as AppLocale;
  }
}