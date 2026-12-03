'use client';

import { Link } from '@/core/lib/navigation';
import { useTranslations } from '@/core/lib/translations';

/**
 * The slim header shown INSTEAD of the site header on `/checkout`
 * (`<HideOnCheckout fallback={<CheckoutHeader ... />}>`, see site-chrome-gate.tsx).
 *
 * The full header is an exit, so it is hidden there. But a shopper with no way
 * back at all is stuck: they cannot reach the home page, and cannot reach the cart
 * to change what they are buying. This gives exactly those two ways out and nothing
 * else: the brand (to `/`) and a link to the cart. No menu, search, account, language
 * or announcement bar.
 *
 * `logo` and `storeName` come from the layout (the merchant's header content), so a
 * store with an uploaded logo shows it here too.
 */
export function CheckoutHeader({
  logo,
  storeName,
}: {
  logo?: { src: string; alt?: string } | null;
  storeName?: string;
}) {
  const t = useTranslations('nav');
  const brandLabel = logo?.alt || storeName || 'Store';

  return (
    <header className="border-border bg-background border-b">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-2 font-semibold ltr:tracking-tight"
          aria-label={brandLabel}
        >
          {logo?.src ? (
            // eslint-disable-next-line @next/next/no-img-element -- merchant-supplied URL, dynamic optimization handled by CDN
            <img src={logo.src} alt={logo.alt ?? brandLabel} className="h-8 w-auto" />
          ) : (
            <span className="truncate text-lg">{brandLabel}</span>
          )}
        </Link>
        <Link
          href="/cart"
          className="text-foreground hover:text-primary shrink-0 text-sm font-medium underline-offset-4 hover:underline"
        >
          {t('cart')}
        </Link>
      </div>
    </header>
  );
}
