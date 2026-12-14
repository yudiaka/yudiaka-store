
/* Two-language store: every internal link and navigation gets the current language prefix (`/en` for English). */
'use client';

import NextLink from 'next/link';
import { usePathname, useRouter as useNextRouter } from 'next/navigation';
import { forwardRef, useMemo, type ComponentProps } from 'react';
import { defaultLocale } from '@/i18n';
import { useLocale } from '@/core/providers/locale-provider';

/** `/foo` → `/en/foo` on an English page; unchanged on a Hebrew page, for external URLs and for already-prefixed paths. */
export function withLocale(href: string, locale: string): string {
  if (locale === defaultLocale) return href;
  if (!href.startsWith('/') || href.startsWith('//')) return href;
  if (href === `/${locale}` || href.startsWith(`/${locale}/`) || href.startsWith(`/${locale}?`)) return href;
  return href === '/' ? `/${locale}` : `/${locale}${href}`;
}

type NextLinkProps = ComponentProps<typeof NextLink>;

/** Locale-aware `next/link`. */
export const Link = forwardRef<HTMLAnchorElement, NextLinkProps>(function Link({ href, ...rest }, ref) {
  const locale = useLocale();
  const localized =
    typeof href === 'string'
      ? withLocale(href, locale)
      : href && typeof href === 'object' && typeof href.pathname === 'string'
        ? { ...href, pathname: withLocale(href.pathname, locale) }
        : href;
  return <NextLink ref={ref} href={localized} {...rest} />;
});

/** Locale-aware router: push/replace/prefetch add the current language prefix. */
export function useRouter() {
  const router = useNextRouter();
  const locale = useLocale();
  return useMemo(
    () => ({
      ...router,
      push: (href: string, options?: Parameters<typeof router.push>[1]) =>
        router.push(withLocale(href, locale), options),
      replace: (href: string, options?: Parameters<typeof router.replace>[1]) =>
        router.replace(withLocale(href, locale), options),
      prefetch: (href: string, options?: Parameters<typeof router.prefetch>[1]) =>
        router.prefetch(withLocale(href, locale), options),
    }),
    [router, locale]
  );
}

/** Is this href a path on THIS site? Exactly one leading slash (see the multi-language build). */
function isInternalHref(href: string): boolean {
  if (href.startsWith('?')) return true;
  return href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/\\');
}

export type SmartLinkProps = Omit<ComponentProps<'a'>, 'href'> & {
  /** Anything a CMS or a merchant can type into a menu: a path, a URL, `mailto:`, `tel:`, `#id`. */
  href: string;
  prefetch?: boolean | null;
  replace?: boolean;
  scroll?: boolean;
};

/**
 * One link component for hrefs whose shape you do not control — menu items,
 * footer columns, announcement bars, merchant-written URLs.
 *
 * - `/path` (single leading slash) → Next's `Link`: client-side navigation, no
 *   full page reload.
 * - `https://…`, `http://…`, `mailto:`, `tel:`, `#anchor`, `//host/…` and anything
 *   with `target="_blank"` → a plain `<a>`.
 *
 * Do NOT write `<a href={item.url}>` in `src/ui`: a raw anchor reloads the whole
 * page on every click, which is exactly what this component exists to avoid.
 * The lint rule in `.eslintrc.json` enforces it.
 */
export function SmartLink({ href, prefetch, replace, scroll, rel, ...rest }: SmartLinkProps) {
  const locale = useLocale();
  const opensNewTab = rest.target === '_blank';
  const safeRel = rel ?? (opensNewTab ? 'noopener noreferrer' : undefined);

  if (isInternalHref(href) && !opensNewTab) {
    return (
      <NextLink
        href={withLocale(href, locale)}
        prefetch={prefetch}
        replace={replace}
        scroll={scroll}
        rel={safeRel}
        {...rest}
      />
    );
  }
  return <a href={href} rel={safeRel} {...rest} />;
}

/** The current path without the /en prefix. */
export function usePathnameWithoutLocale(): string {
  return stripLocale(usePathname() ?? '/');
}

/** /en/foo → /foo, /en → /. */
export function stripLocale(pathname: string): string {
  if (pathname === '/en') return '/';
  return pathname.startsWith('/en/') ? pathname.slice(3) : pathname;
}

