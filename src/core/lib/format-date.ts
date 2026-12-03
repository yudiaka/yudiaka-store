import { defaultLocale } from '@/i18n';

/**
 * The language dates are written in: the language of the PAGE the shopper is on, not of their
 * browser. `toLocaleDateString(undefined, ...)` reads the browser's language, so a Hebrew store opened in
 * an English browser printed "November 24" in the middle of a Hebrew sentence.
 *
 * On the server (no `document`) it falls back to the store's default language.
 */
export function dateLocale(): string {
  if (typeof document !== 'undefined') {
    const lang = document.documentElement.lang;
    if (lang) return lang;
  }
  return defaultLocale;
}

/** A date such as "24 בנובמבר 2026", in the page language. Empty for a value that is not a date. */
export function formatLocalDate(
  value: Date | string | number,
  options?: Intl.DateTimeFormatOptions
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString(dateLocale(), options);
  } catch {
    // A locale tag the runtime does not know: the browser default beats a thrown render.
    return date.toLocaleDateString(undefined, options);
  }
}

/** A date with its time, in the page language. Empty for a value that is not a date. */
export function formatLocalDateTime(
  value: Date | string | number,
  options?: Intl.DateTimeFormatOptions
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(dateLocale(), options);
  } catch {
    return date.toLocaleString(undefined, options);
  }
}
