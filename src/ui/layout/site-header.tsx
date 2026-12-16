/**
 * Site header: midnight-navy band with a gold hairline, brand + tagline at the
 * start, round gold-outlined actions at the end, and the category menu on its
 * own row underneath (desktop) or in a drawer (mobile).
 *
 * The menu is always the store's category map in `judaica-nav.ts`, so shoppers
 * can browse by category. The dashboard header's own nav items (Sell → Content
 * → Header) are ignored here: the default seeded menu there (shop/blog/contact)
 * would otherwise hide every category. Logo and CTA still come from it. `.chrome-navy` re-points the colour tokens inside the
 * header, so the shared action islands (search, account, wishlist, cart)
 * render light-on-navy without forks.
 */
import * as React from 'react';
import { Link, SmartLink } from '@/core/lib/navigation';
import type { Content } from 'brainerce';
import { getServerNamespace } from '@/core/lib/server-messages';
import { HeaderAccount } from './header-account';
import { HeaderCart } from './header-cart';
import { HeaderWishlist, HeaderWishlistMenuItem } from './header-wishlist';
import { HeaderMobileMenu } from './header-mobile-menu';
import { HeaderSearch } from './header-search';
import { RegionSwitcher } from '@/ui/layout/region-switcher';
import { LanguageSwitcher } from '@/ui/layout/language-switcher';
import { IconMenu } from '@/ui/shared/icons';
import { ChevronDown } from 'lucide-react';
import { resolveNavUrl } from '@/ui/layout/nav-url';
import { CATEGORY_GROUPS, FLAT_NAV, categoryHref } from './judaica-nav';

interface SiteHeaderProps {
  header: Content<'HEADER'> | null;
  storeName?: string;
}

type NavEntry =
  | { kind: 'link'; href: string; label: string; highlight?: boolean }
  | { kind: 'group'; href: string; label: string; items: { href: string; label: string }[] };

const linkCls =
  'rounded-md py-1 text-[1.0625rem] font-bold text-gold';

export async function SiteHeader({ header, storeName }: SiteHeaderProps) {
  const t = await getServerNamespace('judaica');
  const data = header?.data;
  const logo = data?.logo;
  const cta = data?.cta;
  const brandLabel = logo?.alt || storeName || 'Store';

  const nav: NavEntry[] = [
    ...FLAT_NAV.map((l) => ({ kind: 'link' as const, href: l.href, label: t[l.labelKey] })),
    ...CATEGORY_GROUPS.filter((g) => g.slug !== 'creations').map((g) => ({
      kind: 'group' as const,
      href: categoryHref(g.slug),
      label: t[g.navKey],
      items: g.items.map((i) => ({ href: categoryHref(i.slug), label: t[i.labelKey] })),
    })),
    { kind: 'link' as const, href: '/contact', label: t.navContact },
  ];

  return (
    <header className="chrome-navy wash-navy sticky top-0 z-40 border-b-2 border-gold text-foreground">
      <div className="container-narrow">
        {/* On narrow screens the buttons wrap below the store name instead of hiding it. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4">
          <Link href="/" aria-label={brandLabel} className="flex min-w-0 flex-col rounded-lg">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- merchant-supplied URL
              <img src={logo.src} alt={logo.alt} className="h-10 w-auto object-contain" />
            ) : (
              <>
                <span className="truncate font-display text-2xl font-black leading-tight text-gold sm:text-[1.75rem]">
                  {brandLabel}
                </span>
                <span className="truncate text-sm text-muted-foreground">{t.tagline}</span>
              </>
            )}
          </Link>

          <div className="flex items-center gap-1.5 max-[359px]:gap-1 sm:gap-2">
            <HeaderSearch />
            {cta ? (
              <SmartLink href={resolveNavUrl(cta.url)} className="btn-gold btn-sm hidden lg:inline-flex">
                {cta.label}
              </SmartLink>
            ) : null}
            <div className="hidden sm:contents">
              <RegionSwitcher />
            </div>
            <React.Suspense fallback={null}>
              <LanguageSwitcher />
            </React.Suspense>
            <HeaderAccount />
            <HeaderWishlist hideOnMobile />
            <HeaderCart />

            <HeaderMobileMenu className="group relative lg:hidden">
              <summary
                className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border-2 border-[#E6C565] bg-[#C9A227] text-[#0E1735] [&::-webkit-details-marker]:hidden"
                aria-label={t.menu}
              >
                <IconMenu size={20} />
              </summary>
              <nav
                aria-label={t.mainNav}
                className="absolute end-0 top-14 z-50 max-h-[75vh] w-72 overflow-y-auto rounded-2xl border bg-background p-2 shadow-xl"
              >
                <ul className="flex flex-col">
                  {nav.map((entry) => (
                    <li key={`m-${entry.href}`}>
                      <SmartLink
                        href={entry.href}
                        className="block rounded-lg px-3 py-2.5 text-base font-semibold text-foreground hover:bg-secondary"
                      >
                        {entry.label}
                      </SmartLink>
                      {entry.kind === 'group' && (
                        <ul className="mb-1 ms-3 border-s border-[#C9A227]/40 ps-2">
                          {entry.items.map((sub) => (
                            <li key={sub.href}>
                              <SmartLink
                                href={sub.href}
                                className="block rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
                              >
                                {sub.label}
                              </SmartLink>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                  <li className="sm:hidden">
                    <HeaderWishlistMenuItem className="block rounded-lg px-3 py-2.5 text-base font-semibold text-foreground hover:bg-secondary" />
                  </li>
                  <li className="flex flex-wrap items-center gap-2 px-3 py-2 empty:hidden sm:hidden">
                    <RegionSwitcher />
                  </li>
                </ul>
              </nav>
            </HeaderMobileMenu>
          </div>
        </div>

        <nav
          aria-label={t.mainNav}
          className="hidden border-t border-[#C9A227]/40 py-3 lg:block"
        >
          <ul className="flex flex-wrap items-center gap-x-3 gap-y-2 xl:gap-x-6">
            {nav.map((entry, i) =>
              entry.kind === 'link' ? (
                <li key={entry.href}>
                  <SmartLink href={entry.href} className={linkCls}>
                    {entry.label}
                  </SmartLink>
                </li>
              ) : (
                <li key={entry.href} className="group/dd relative">
                  <SmartLink href={entry.href} className={`${linkCls} inline-flex items-center gap-1`}>
                    {entry.label}
                    <ChevronDown size={16} aria-hidden="true" />
                  </SmartLink>
                  {/* The last menu opens toward the page, or it would stick out past the screen edge. */}
                  <ul className={`${i >= nav.length - 2 ? 'end-0' : 'start-0'} invisible absolute top-full z-50 mt-2 min-w-[13rem] rounded-xl border border-[#C9A227]/60 bg-card-surface p-2 opacity-0 shadow-[0_10px_24px_rgba(14,23,53,0.14)] transition-opacity group-focus-within/dd:visible group-focus-within/dd:opacity-100 group-hover/dd:visible group-hover/dd:opacity-100`}>
                    {entry.items.map((sub) => (
                      <li key={sub.href}>
                        <SmartLink
                          href={sub.href}
                          className="flex min-h-11 items-center rounded-lg px-3.5 text-[1.0625rem] font-semibold text-[#14204A] hover:bg-[#F5F1E6]"
                        >
                          {sub.label}
                        </SmartLink>
                      </li>
                    ))}
                  </ul>
                </li>
              )
            )}
          </ul>
        </nav>
      </div>
    </header>
  );
}
