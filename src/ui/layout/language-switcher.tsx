'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale } from '@/core/providers/locale-provider';
import { stripLocale } from '@/core/lib/navigation';

/**
 * עברית ⇄ English. A full page load on purpose (a plain anchor, not <Link>): the page language
 * sets <html lang/dir> in the root layout, which a client-side navigation would keep as it was.
 */
export function LanguageSwitcher({ className }: { className?: string }) {
  const locale = useLocale();
  const pathname = usePathname() ?? '/';
  const search = useSearchParams()?.toString();
  const base = stripLocale(pathname);
  const target = locale === 'en' ? base : base === '/' ? '/en' : `/en${base}`;
  const href = search ? `${target}?${search}` : target;
  const isEnglish = locale === 'en';
  return (
    // A full page load is required here (see above), so a plain anchor and not SmartLink.
    // eslint-disable-next-line no-restricted-syntax
    <a
      href={href}
      hrefLang={isEnglish ? 'he' : 'en'}
      lang={isEnglish ? 'he' : 'en'}
      className={
        className ??
        'inline-flex h-11 items-center justify-center rounded-full border-2 border-[#E6C565] px-3 max-[359px]:px-1.5 text-sm font-bold text-[#E6C565] hover:bg-[#C9A227] hover:text-[#0E1735]'
      }
      aria-label={isEnglish ? 'עברית – מעבר לאתר בעברית' : 'English – switch to the English site'}
    >
      {isEnglish ? 'עברית' : 'English'}
    </a>
  );
}
