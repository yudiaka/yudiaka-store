import { useCallback } from 'react';
import { getMessages, messages } from '@/i18n';
import { useLocale } from '@/core/providers/locale-provider';

type Messages = typeof messages;
type Namespace = keyof Messages;

export function useTranslations<N extends Namespace>(namespace: N) {
  const locale = useLocale();
  return useCallback(
    (key: string, values?: Record<string, string>): string => {
      const ns = getMessages(locale)[namespace] as Record<string, string> | undefined;
      const fallback = messages[namespace] as Record<string, string>;
      let result = ns?.[key] || fallback[key] || `${String(namespace)}.${key}`;
      if (values) {
        for (const [k, v] of Object.entries(values)) {
          result = result.replace(`{${k}}`, v);
        }
      }
      return result;
    },
    [namespace, locale]
  );
}