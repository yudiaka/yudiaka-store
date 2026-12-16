import type { Metadata } from 'next';
import { getRequestLocale } from '@/core/lib/request-locale';
import { Suspense } from 'react';
import { getServerClient } from '@/core/lib/brainerce.server';
import { localizeStoreInfo, shareImage } from '@/core/lib/localize-store-info';
import { getRegionId } from '@/core/lib/region.server';
import { HOME_FEATURED_LIMIT } from '@/core/lib/listing-query';
import { localizedAlternates } from '@/core/lib/localized-metadata';
import { buildMetaDescription } from '@/core/lib/seo';
import { OrganizationJsonLd } from '@/components/seo/organization-json-ld';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';
import { ListingSeedProvider, type HomeSeed } from '@/core/providers/listing-seed';
import { RichTextBlock } from '@/ui/layout/rich-text-block';
import { HeroBanners, hasHeroBanners, type HeroBannersBlock } from '@/ui/home/hero-banners';
import { HomeClient } from '@/ui/home/home-client';
import { ReferralGreeting } from '@/components/referral/referral-greeting';
import { BrainerceBotEntry } from '@/components/brainerce-bot-entry';

// `locale` exists only on a multi-language storefront (the `[locale]` segment);
// a single-language one has no params at all.
type Props = { params: Promise<{ locale?: string }> };

// Build homepage metadata server-side so Google, Facebook, WhatsApp etc.
// see a real <meta name="description"> on first request. Falls back to the
// store name when the merchant hasn't authored a meta description yet.
//
// The canonical lives HERE, not in the root layout: a layout-level canonical is
// inherited by every page that does not set its own, which told Google that the
// FAQ, the blog and every other page were duplicates of the homepage.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  try {
    await params;
    // The page language comes from the URL (/en/... → English), resolved by the middleware.
    const locale: string = await getRequestLocale();
    const storeInfo = localizeStoreInfo(
      await (await getServerClient(locale)).getStoreInfo(),
      locale
    );
    const description = buildMetaDescription(storeInfo.metaDescription) || undefined;
    // Keyword-bearing home title: the store name alone told Google nothing about what is sold here.
    const homeTitle =
      locale === 'en'
        ? `${storeInfo.name} | Handmade Judaica on Parchment – Mizmor LeToda and More`
        : `${storeInfo.name} | מזמור לתודה ויצירות יודאיקה על קלף בעבודת יד`;
    return {
      title: { absolute: homeTitle },
      description,
      alternates: (await localizedAlternates('/')).alternates,
      // `openGraph` replaces the layout's object wholesale rather than merging
      // into it, so `siteName` has to be repeated or the tag disappears.
      openGraph: {
        title: homeTitle,
        description,
        siteName: storeInfo.name,
        type: 'website',
        ...shareImage(locale),
      },
      twitter: {
        card: 'summary_large_image',
        title: homeTitle,
        description,
      },
    };
  } catch {
    return {};
  }
}

export default async function HomePage({ params }: Props) {
  await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  // Fetch store info server-side so the JSON-LD is in the initial HTML —
  // crawlers and AI Overviews see it without needing to execute JavaScript.
  // Failure here is non-fatal: the client component re-fetches via the
  // StoreProvider so the page still renders.
  //
  // Also fetch the merchant's homepage intro (RICH_TEXT key='main'). When
  // present, it renders as a sanitized HTML block above the product grid —
  // typical use is brand introduction, value-prop copy, or a seasonal
  // announcement that needs more formatting than the AnnouncementBar.
  // When absent, RichTextBlock returns null cleanly so the layout collapses
  // to just the product grid.
  const client = await getServerClient(locale);
  const regionId = await getRegionId();
  // The merchant's homepage hero pictures (Sell → Content → Banners, key `home-hero`). Read through
  // a structural type so a scaffold on an SDK older than 3.27 still compiles: there the namespace
  // is absent, this is null and the stock hero stays. A missing or draft entry is null too.
  const bannersApi = (
    client.content as unknown as {
      banners?: { get(key: string): Promise<HeroBannersBlock | null> };
    }
  ).banners;
  const [storeInfo, intro, heroBanners, featured] = await Promise.all([
    client
      .getStoreInfo()
      .then((info) => localizeStoreInfo(info, locale))
      .catch(() => null),
    client.content.richText.get('main').catch(() => null),
    bannersApi ? bannersApi.get('home-hero').catch(() => null) : Promise.resolve(null),
    // The featured grid, fetched here so the initial HTML carries real
    // products. Without it the page was a spinner until the browser ran
    // JavaScript, which is all a non-rendering crawler ever saw of the
    // homepage. A failure is non-fatal: the client hook fetches instead.
    client
      .getProducts({
        limit: HOME_FEATURED_LIMIT,
        sortBy: 'createdAt',
        sortOrder: 'desc',
        ...(regionId ? { regionId } : {}),
      })
      .catch(() => null),
  ]);
  const homeSeed: HomeSeed | null = featured ? { products: featured.data, regionId } : null;

  const baseUrl = await getCanonicalSiteUrl();

  return (
    <>
      {storeInfo && baseUrl ? <OrganizationJsonLd storeInfo={storeInfo} baseUrl={baseUrl} /> : null}
      {/* Referral landing. A referral link is `/?ref=<code>`, so it lands here.
          Renders nothing without a valid `?ref=`, and nothing at all on a store
          with referrals switched off. The Suspense boundary is required: the
          component reads `useSearchParams()`, which would otherwise opt this
          whole page out of static rendering. */}
      <Suspense fallback={null}>
        <ReferralGreeting className="mt-6" />
      </Suspense>
      <HeroBanners block={heroBanners} />
      {/* The assistant's question for a purchase ("What would you like to put together, and what is your
          budget?"). Draws nothing until the merchant switches the bot Live. */}
      <BrainerceBotEntry className="mx-auto mt-6 max-w-3xl px-4 sm:px-6 lg:px-8" />
      <RichTextBlock
        block={intro}
        className="prose prose-sm dark:prose-invert mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-8"
      />
      <ListingSeedProvider home={homeSeed}>
        <HomeClient hasHeroBanners={hasHeroBanners(heroBanners)} />
      </ListingSeedProvider>
    </>
  );
}
