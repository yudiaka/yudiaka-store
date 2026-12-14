import heMessages from '../messages/he.json';
import enMessages from '../messages/en.json';

/**
 * Two interface languages: Hebrew (default, unprefixed URLs) and English (`/en/...`).
 * The middleware maps `/en/foo` onto the same route as `/foo` and tells the page which
 * language it is in through the `x-locale` request header (see core/lib/request-locale.ts).
 */
export const defaultLocale = 'he';
export const locales = ['he', 'en'] as const;
export type AppLocale = (typeof locales)[number];

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}

/** Every key exists in Hebrew; English falls back to Hebrew key by key if a string is missing. */
export const messages = heMessages;
type Messages = typeof heMessages;

const byLocale: Record<AppLocale, Messages> = {
  he: heMessages,
  en: enMessages as unknown as Messages,
};

export function getMessages(locale: string | undefined | null): Messages {
  return isAppLocale(locale) ? byLocale[locale] : heMessages;
}

export function getDirection(locale: string | undefined | null): 'rtl' | 'ltr' {
  return locale === 'en' ? 'ltr' : 'rtl';
}

/** Back-compat for code that read the single direction constant. */
export const direction = 'rtl' as 'ltr' | 'rtl';