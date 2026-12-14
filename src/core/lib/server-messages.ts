import { getMessages, messages } from '@/i18n';
import { getRequestLocale } from '@/core/lib/request-locale';

/**
 * One message namespace for a SERVER component, in the request language (or `locale` when given).
 * A key missing in English falls back to the Hebrew string.
 */
export async function getServerNamespace(
  namespace: string,
  locale?: string
): Promise<Record<string, string>> {
  const loc = locale ?? (await getRequestLocale());
  const base = ((messages as Record<string, Record<string, string>>)[namespace] ?? {}) as Record<string, string>;
  const local = ((getMessages(loc) as Record<string, Record<string, string>>)[namespace] ?? {}) as Record<string, string>;
  return { ...base, ...local };
}