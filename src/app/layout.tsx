
import type { Metadata } from 'next';
import { assistant as sans } from '@/fonts/assistant';
import { frankRuhlLibre as serif } from '@/fonts/frank-ruhl-libre';
import { StoreProvider } from '@/core/providers/store-provider';
import { AnnouncementBar } from '@/ui/layout/announcement-bar';
import { SiteHeader } from '@/ui/layout/site-header';
import { DiscountBannerStrip } from '@/ui/home/discount-banner-strip';
import { SiteFooter } from '@/ui/layout/site-footer';
import { CartDrawer } from '@/ui/cart/cart-drawer';
import { BrainerceBotWidget } from '@/components/brainerce-bot';
import { HideOnCheckout } from '@/components/site-chrome-gate';
import { CheckoutHeader } from '@/components/checkout-header';
import { TrackingBootstrap } from '@/components/tracking-bootstrap';
import { getServerClient, fetchStoreInfo } from '@/core/lib/brainerce.server';
import { resolveRegion } from '@/core/lib/region.server';
import { getNonce } from '@/core/lib/nonce';
import { getPixelScriptUrl } from '@/core/lib/pixel';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';
import { getServerNamespace } from '@/core/lib/server-messages';
import { resolveStoreName, buildTitleTemplate } from '@/core/lib/store-name';
import { STORE_NAME_EN, shareImage } from '@/core/lib/localize-store-info';
import { buildMetaDescription } from '@/core/lib/seo';
import { getRequestLocale } from '@/core/lib/request-locale';
import { LocaleProvider } from '@/core/providers/locale-provider';
import { getDirection } from '@/i18n';
import './globals.css';

// Atelier: Assistant (clean Hebrew grotesque) for body, Frank Ruhl Libre
// (Hebrew serif, the gallery voice) for display. Both are self-hosted woff2 files under
// src/fonts/ (next/font/local), so `next build` never calls Google Fonts. They expose the
// CSS variables --font-sans / --font-serif, consumed by tailwind's font-sans / font-serif
// and the h1-h3 base styles.

// Resolved per request rather than read from a hardcoded env default: the
// scaffolder cannot know the deploy domain, so `metadataBase` is the one
// value that must never be guessed. See core/lib/site-url.ts.
//
// The store NAME is resolved the same way, and for the same reason: under
// `--defer-connection` the scaffolder only knew the directory name. Live
// `storeInfo.name` wins (`fetchStoreInfo` is `cache()`-wrapped, so this shares
// the layout's fetch), then the build-time NEXT_PUBLIC_STORE_NAME, then the
// scaffold literal — see core/lib/store-name.ts.
export async function generateMetadata(): Promise<Metadata> {
  const [baseUrl, storeInfo, locale] = await Promise.all([
    getCanonicalSiteUrl(),
    fetchStoreInfo(),
    getRequestLocale(),
  ]);
  const storeName = resolveStoreName(storeInfo, locale === 'en' ? STORE_NAME_EN : undefined);
  return {
  metadataBase: new URL(baseUrl),
  title: {
    default: storeName,
    template: buildTitleTemplate(storeName),
  },
  description: buildMetaDescription(storeInfo?.metaDescription) || storeName,
  openGraph: {
    siteName: storeName,
    locale: locale === 'en' ? 'en_US' : 'he_IL',
    type: 'website',
    ...shareImage(locale),
  },
  robots: {
    index: true,
    follow: true,
  },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = await getNonce();
  const locale = await getRequestLocale();
  const pixelSrc = getPixelScriptUrl();

  // Merchant-driven layout chrome — fetched server-side. Each call falls back
  // to null/[] on 404 so the layout never crashes when the merchant hasn't
  // seeded a particular content type yet. New stores ship with default rows
  // seeded by the backend (StoresService.seedDefaultContent).
  const client = await getServerClient();
  const [announcements, siteHeader, siteFooter, storeInfo, discountBanners, regionInfo] =
    await Promise.all([
    client.content.announcement.list().catch(() => []),
    client.content.header.get('main').catch(() => null),
    client.content.footer.get('main').catch(() => null),
    // SSR-fetch store config so PriceDisplay / FreeShippingBar / upsell UI
    // render with the real currency, feature flags, and i18n config at frame 0
    // — without this, Googlebot sees USD/defaults baked into the HTML.
    fetchStoreInfo(),
    // Store-wide discount banners. Fetched here rather than on the home
    // page so they render below the header on EVERY page. `.catch(() => [])`
    // keeps a store with no active discounts (and an API hiccup) silent:
    // the strip itself returns null on an empty array.
    client.getDiscountBanners().catch(() => []),
    // Which region prices this request: the shopper's cookie, else the edge
    // geo header, else the store default. Resolved here so SSR and the client
    // agree from frame 0 and every page shares one round trip (it is
    // `cache()`-wrapped). Never throws: a store with no regions answers
    // `{ regions: [], region: null }` and every consumer then sends no
    // `regionId`, which is what this storefront did before regions existed.
    resolveRegion(),
  ]);
  // One resolved name for the JSON-LD, the header and the footer. Live data
  // first; the scaffold-time literal is only the last fallback.
  const storeName = resolveStoreName(storeInfo, locale === 'en' ? STORE_NAME_EN : undefined);
  // Feed title in the request locale (a literal "Blog" was every language's).
  const seoStrings = await getServerNamespace('seo');

  return (
    <html lang={locale} dir={getDirection(locale)} data-scroll-behavior="smooth">
      <head>
        {/* No Organization JSON-LD here. This layout wraps EVERY page, and the
            homepage already emits the full Organization + WebSite block
            (components/seo/organization-json-ld.tsx); a second, thinner
            Organization on the same page is a duplicate entity, not a reinforcement.
            Organization data belongs on the homepage only. */}
        {/* Google Search Console verification — token set by the merchant in
            the dashboard (channel settings → Google site verification). Also
            what the Merchant Center website claim checks for. Renders nothing
            until a token is configured. */}
        {storeInfo?.seo?.googleSiteVerification ? (
          <meta name="google-site-verification" content={storeInfo.seo.googleSiteVerification} />
        ) : null}
        {/* RSS autodiscovery — feed readers and aggregators find the blog feed
            from any page. The route itself lives at /blog/rss.xml. */}
        <link rel="alternate" type="application/rss+xml" title={seoStrings.blog ?? ''} href="/blog/rss.xml" />
        {/* Brainerce cookieless traffic analytics — auto-tracks pageviews +
            SPA route changes. Cookieless (no consent banner needed); the
            merchant can toggle it per sales channel in the dashboard. The pixel host
            follows the API URL, and a local API URL loads no pixel at all, so a dev
            session never records pageviews against the real channel (core/lib/pixel.ts). */}
        {pixelSrc ? (
          <script
            defer
            src={pixelSrc}
            data-channel={
              process.env.NEXT_PUBLIC_BRAINERCE_SALES_CHANNEL_ID || 'vc_REPLACE_ME_RUN_npm_run_connect'
            }
            nonce={nonce}
            suppressHydrationWarning
          />
        ) : null}
      </head>
      <body className={`${sans.variable} ${serif.variable} font-sans`}>
        <LocaleProvider locale={locale}>
        <StoreProvider
          initialStoreInfo={storeInfo}
          initialRegions={regionInfo.regions}
          initialRegion={regionInfo.region}
          initialCountry={regionInfo.country}
        >
          {/* Mounted ahead of the page tree on purpose: React runs effects in
              tree order, so booting the tags here guarantees fbq/ttq exist by
              the time a page component fires its first e-commerce event. */}
          <TrackingBootstrap />
          <div className="min-h-screen flex flex-col">
            {/* The chrome is an exit. On /checkout it is not rendered (any
                language: /he/checkout counts), so a shopper with a full cart has
                nowhere to wander off to. See components/site-chrome-gate.tsx. */}
            <HideOnCheckout
              fallback={<CheckoutHeader logo={siteHeader?.data?.logo} storeName={storeName} />}
            >
              <AnnouncementBar announcements={announcements} />
              <SiteHeader header={siteHeader} storeName={storeName} />
              <DiscountBannerStrip banners={discountBanners} />
            </HideOnCheckout>
            <main className="flex-1">{children}</main>
            <HideOnCheckout>
              <SiteFooter footer={siteFooter} storeName={storeName} />
            </HideOnCheckout>
          </div>
          <CartDrawer />
          <BrainerceBotWidget />
        </StoreProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}

