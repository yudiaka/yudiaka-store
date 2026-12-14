import type { Metadata } from 'next';
import { getRequestLocale } from '@/core/lib/request-locale';
import { notFound, permanentRedirect } from 'next/navigation';
import { BrainerceError } from 'brainerce';
import { getServerClient, fetchStoreInfo, getBrandBySlugOnce } from '@/core/lib/brainerce.server';
import { getRegionId } from '@/core/lib/region.server';
import { localePath } from '@/core/lib/locale-path';
import { getServerNamespace } from '@/core/lib/server-messages';
import { buildMetaDescription } from '@/core/lib/seo';
import { decodeSlug } from '@/core/lib/utils';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';
import { CdnImage } from '@/ui/shared/cdn-image';
import { ProductGrid } from '@/ui/product/product-grid';

type Props = {
  params: Promise<{ slug: string; locale?: string }>;
};

/**
 * Brand landing page: every published product of one brand. Ranks for "<brand> <thing>" queries that individual
 * product pages never capture. The brand description is PLAIN TEXT in the dashboard, so it renders as text (React
 * escapes it), never through `dangerouslySetInnerHTML`. Products come from getProducts, so this page is one metadata
 * read + one listing read.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  try {
    const [brand, storeInfo] = await Promise.all([
      getBrandBySlugOnce(locale, slug),
      fetchStoreInfo(locale),
    ]);
    const description = buildMetaDescription(brand.description) || brand.name;
    const canonicalSlug = brand.slug || slug;
    // `localePath`, not `/${locale}/...`: the default locale arrives as a real
    // `params.locale` too, and its prefixed URL is the one the middleware
    // 308-redirects away, so a canonical built that way names a redirecting URL.
    const canonicalPath = localePath(locale, `/brand/${canonicalSlug}`);

    // hreflang: brand URLs use the same slug across locales (only the locale
    // prefix changes), the same convention the sitemap emits, so the alternates
    // always match real, crawlable URLs.
    const supportedLocales = storeInfo?.i18n?.supportedLocales ?? [];
    const defaultLoc = storeInfo?.i18n?.defaultLocale ?? storeInfo?.language ?? '';
    const baseUrl = await getCanonicalSiteUrl();
    const hreflangLanguages =
      supportedLocales.length > 1
        ? Object.fromEntries([
            ...supportedLocales.map((loc) => [
              loc,
              loc === defaultLoc
                ? `${baseUrl}/brand/${canonicalSlug}`
                : `${baseUrl}/${loc}/brand/${canonicalSlug}`,
            ]),
            ['x-default', `${baseUrl}/brand/${canonicalSlug}`],
          ])
        : undefined;

    return {
      title: brand.name,
      description,
      alternates: {
        canonical: canonicalPath,
        ...(hreflangLanguages ? { languages: hreflangLanguages } : {}),
      },
      // `siteName` repeated: this object replaces the root layout's, not merges.
      openGraph: {
        title: brand.name,
        description,
        ...(storeInfo?.name ? { siteName: storeInfo.name } : {}),
        type: 'website',
        images: brand.logo ? [{ url: brand.logo, alt: brand.name }] : [],
      },
      twitter: {
        card: brand.logo ? 'summary_large_image' : 'summary',
        title: brand.name,
        description,
        images: brand.logo ? [brand.logo] : [],
      },
    };
  } catch (err) {
    if (err instanceof BrainerceError && err.statusCode === 404) {
      const seo = await getServerNamespace('seo', locale);
      return { title: seo.brandNotFound ?? '' };
    }
    // Anything else (channel origin rejection, network failure) hits the page
    // render below too and surfaces there — don't stamp a misleading title.
    return {};
  }
}

export default async function BrandPage({ params }: Props) {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  const client = await getServerClient(locale);

  // Only a genuine 404 becomes a storefront 404; a 403 from the channel's
  // origin check or a network failure must surface as the error it is, not
  // masquerade as a missing brand (or an empty one).
  const brand = await getBrandBySlugOnce(locale, slug).catch((err: unknown) => {
    if (err instanceof BrainerceError && err.statusCode === 404) return null;
    throw err;
  });
  if (!brand) {
    // The slug may have been RENAMED in the dashboard: the platform records the old one. 301 it to
    // the current slug so inbound links and ranking carry over; a genuine unknown is the 404.
    //
    // ⛔ Structural on purpose: `resolveSlugRedirect` accepts 'brand' only from SDK 3.33.0, while the
    // scaffolder's floor is lower (versions.ts). On an older SDK the method still exists and sends the
    // type unchanged, the API answers "no redirect" and this falls through to the 404 as before.
    // Remove the cast (and keep the `.catch`) once the floor is >= 3.33.0.
    const redirect = await (
      client as unknown as {
        resolveSlugRedirect(
          entityType: 'brand',
          slug: string
        ): Promise<{ currentSlug: string } | null>;
      }
    )
      .resolveSlugRedirect('brand', slug)
      .catch(() => null);
    if (redirect) {
      permanentRedirect(localePath(locale, `/brand/${redirect.currentSlug}`));
    }
    notFound();
  }

  // The listing endpoint owns pagination/FX/publish gating, and filters by the brand's ID (never the slug).
  // `regionId` on the listing read too: a brand grid that prices in the default region while the product
  // page prices in the buyer's is worse than neither doing it. Resolves to undefined on a single-region
  // store, which makes this call byte-identical to what it was.
  const { data: products } = await client.getProducts({
    brands: [brand.id],
    limit: 48,
    regionId: await getRegionId(),
  });

  return (
    <div className="container mx-auto px-4 py-8">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        {brand.logo ? (
          <CdnImage
            src={brand.logo}
            alt={brand.name}
            width={96}
            height={96}
            className="h-24 w-24 shrink-0 rounded-md object-contain"
          />
        ) : null}
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">{brand.name}</h1>
          {brand.description ? (
            // Plain text, not HTML: a brand description has no rich editor, so React's escaping is the whole
            // story here. `whitespace-pre-line` keeps the merchant's line breaks.
            <p className="text-muted-foreground mt-2 max-w-3xl whitespace-pre-line">
              {brand.description}
            </p>
          ) : null}
        </div>
      </header>

      <ProductGrid products={products} />
    </div>
  );
}
