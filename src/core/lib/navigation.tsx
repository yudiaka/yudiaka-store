
/* Single-language store — re-export Next.js navigation as-is */
'use client';

import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';

export { default as Link } from 'next/link';
export { useRouter } from 'next/navigation';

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
  const opensNewTab = rest.target === '_blank';
  const safeRel = rel ?? (opensNewTab ? 'noopener noreferrer' : undefined);

  if (isInternalHref(href) && !opensNewTab) {
    return (
      <NextLink
        href={href}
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

/** The current path. (A single-language store has no locale prefix to strip.) */
export function usePathnameWithoutLocale(): string {
  return usePathname() ?? '/';
}

