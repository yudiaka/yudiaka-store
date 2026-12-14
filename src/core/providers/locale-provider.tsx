'use client';

import { createContext, useContext } from 'react';
import { defaultLocale, type AppLocale } from '@/i18n';
import { getClient } from '@/core/lib/brainerce';

const LocaleContext = createContext<AppLocale>(defaultLocale as AppLocale);

/** Mounted by the root layout with the request language, so client components know which language they render. */
export function LocaleProvider({ locale, children }: { locale: AppLocale; children: React.ReactNode }) {
  // Client-side catalog reads (listings, search, cart) in the page language. Idempotent, so safe during render.
  if (typeof window !== 'undefined') {
    getClient().setLocale(locale === defaultLocale ? undefined : locale);
  }
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): AppLocale {
  return useContext(LocaleContext);
}