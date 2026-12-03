import { messages } from '@/i18n';

/**
 * One message namespace for a SERVER component. Single-language storefront: the
 * one message file is the answer for every request. Same signature as the
 * multi-language build so callers do not branch.
 */
export async function getServerNamespace(
  namespace: string,
  _locale?: string
): Promise<Record<string, string>> {
  return ((messages as Record<string, Record<string, string>>)[namespace] ?? {}) as Record<
    string,
    string
  >;
}

