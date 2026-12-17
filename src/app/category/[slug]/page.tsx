import type { Metadata } from 'next';
import { shareImage } from '@/core/lib/localize-store-info';
import { getRequestLocale } from '@/core/lib/request-locale';
import { notFound, permanentRedirect } from 'next/navigation';
import { BrainerceError } from 'brainerce';
import {
  getServerClient,
  fetchStoreInfo,
  getCategoryBySlugOnce,
} from '@/core/lib/brainerce.server';
import { getRegionId } from '@/core/lib/region.server';
import { localePath } from '@/core/lib/locale-path';
import { getServerNamespace } from '@/core/lib/server-messages';
import { buildMetaDescription } from '@/core/lib/seo';
import { sanitizeHtml } from '@/core/lib/sanitize';
import { decodeSlug } from '@/core/lib/utils';
import { CategoryJsonLd } from '@/components/seo/category-json-ld';
import { BotPageContext } from '@/components/bot-page-context';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';
import { Breadcrumbs } from '@/components/seo/breadcrumbs';
import { ProductGrid } from '@/ui/product/product-grid';

type Props = {
  params: Promise<{ slug: string; locale?: string }>;
};

/**
 * Category (collection) landing page — the highest-leverage organic-SEO
 * surface: it ranks for broad "research intent" queries ("running shoes")
 * that individual product pages never capture. Merchant-authored copy (from
 * the dashboard SEO hub) renders BELOW the grid so products stay above the
 * fold, and CollectionPage + BreadcrumbList structured data feeds rich
 * results + AI answers. Products come from getProducts, so this page is one
 * metadata read + one listing read.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  try {
    const [category, storeInfo] = await Promise.all([
      getCategoryBySlugOnce(locale, slug),
      fetchStoreInfo(locale),
    ]);
    const description =
      category.metaDescription || buildMetaDescription(category.description) || category.name;
    const canonicalSlug = category.slug || slug;
    // `localePath`, not `/${locale}/...`: the default locale arrives as a real
    // `params.locale` too, and its prefixed URL is the one the middleware
    // 308-redirects away, so a canonical built that way names a redirecting URL.
    const canonicalPath = localePath(locale, `/category/${canonicalSlug}`);

    // hreflang: category URLs use the same slug across locales (only the
    // locale prefix changes) — the same convention getCategorySitemapEntries
    // emits, so the alternates always match real, crawlable URLs.
    const supportedLocales = storeInfo?.i18n?.supportedLocales ?? [];
    const defaultLoc = storeInfo?.i18n?.defaultLocale ?? storeInfo?.language ?? '';
    const baseUrl = await getCanonicalSiteUrl();
    const hreflangLanguages =
      supportedLocales.length > 1
        ? Object.fromEntries([
            ...supportedLocales.map((loc) => [
              loc,
              loc === defaultLoc
                ? `${baseUrl}/category/${canonicalSlug}`
                : `${baseUrl}/${loc}/category/${canonicalSlug}`,
            ]),
            ['x-default', `${baseUrl}/category/${canonicalSlug}`],
          ])
        : undefined;

    return {
      title: category.name,
      description,
      alternates: {
        canonical: canonicalPath,
        ...(hreflangLanguages ? { languages: hreflangLanguages } : {}),
      },
      // `siteName` repeated: this object replaces the root layout's, not merges.
      openGraph: {
        title: category.name,
        description,
        ...(storeInfo?.name ? { siteName: storeInfo.name } : {}),
        type: 'website',
        images: category.image
          ? [{ url: category.image, alt: category.name }]
          : locale === 'en' ? shareImage(locale).images : [],
      },
      twitter: {
        card: 'summary_large_image',
        title: category.name,
        description,
        images: category.image ? [category.image] : [],
      },
    };
  } catch (err) {
    if (err instanceof BrainerceError && err.statusCode === 404) {
      const seo = await getServerNamespace('seo', locale);
      return { title: seo.categoryNotFound ?? '' };
    }
    // Anything else (channel origin rejection, network failure) hits the page
    // render below too and surfaces there — don't stamp a misleading title.
    return {};
  }
}

export default async function CategoryPage({ params }: Props) {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  const client = await getServerClient(locale);

  // Only a genuine 404 becomes a storefront 404; a 403 from the channel's
  // origin check or a network failure must surface as the error it is, not
  // masquerade as a missing category (or an empty one).
  const category = await getCategoryBySlugOnce(locale, slug).catch((err: unknown) => {
    if (err instanceof BrainerceError && err.statusCode === 404) return null;
    throw err;
  });
  if (!category) {
    // The slug may have been RENAMED in the dashboard: the platform records the old one. 301 it to
    // the current slug so inbound links and ranking carry over; a genuine unknown is the 404.
    //
    // ⛔ Structural on purpose: `resolveSlugRedirect` accepts 'category' only from SDK 3.33.0, while the
    // scaffolder's floor is lower (versions.ts). On an older SDK the method still exists and sends the
    // type unchanged, the API answers "no redirect" and this falls through to the 404 as before.
    // Remove the cast (and keep the `.catch`) once the floor is >= 3.33.0.
    const redirect = await (
      client as unknown as {
        resolveSlugRedirect(
          entityType: 'category',
          slug: string
        ): Promise<{ currentSlug: string } | null>;
      }
    )
      .resolveSlugRedirect('category', slug)
      .catch(() => null);
    if (redirect) {
      permanentRedirect(localePath(locale, `/category/${redirect.currentSlug}`));
    }
    notFound();
  }

  // The listing endpoint owns pagination/FX/publish gating — reuse it rather
  // than duplicating a product query here.
  // `regionId` on the listing read too: a category grid that prices in the
  // default region while the product page prices in the buyer's is worse than
  // neither doing it. Resolves to undefined on a single-region store, which
  // makes this call byte-identical to what it was.
  const { data: products } = await client.getProducts({
    categories: [category.id],
    limit: 48,
    regionId: await getRegionId(),
  });

  const [baseUrl, seo] = await Promise.all([
    getCanonicalSiteUrl(),
    getServerNamespace('seo', locale),
  ]);
  const url = `${baseUrl}${localePath(locale, `/category/${category.slug || slug}`)}`;
  // One trail, two renderings: the visible breadcrumb and the BreadcrumbList
  // JSON-LD are built from the SAME items. An ancestor without a slug has no
  // page to link to, so it is left out of both rather than linked to a 404.
  const breadcrumbItems = [
    { name: seo.home ?? '', href: localePath(locale, '/') },
    ...category.breadcrumb
      .filter((ancestor) => ancestor.slug)
      .map((ancestor) => ({
        name: ancestor.name,
        href: localePath(locale, `/category/${ancestor.slug}`),
      })),
    { name: category.name, href: undefined as string | undefined },
  ];
  const breadcrumbJsonLd = breadcrumbItems.map((item) => ({
    name: item.name,
    url: item.href ? `${baseUrl}${item.href}` : url,
  }));

  return (
    <>
      <BotPageContext pageType="category" id={category.id} label={category.name} />
      <CategoryJsonLd category={category} url={url} breadcrumbs={breadcrumbJsonLd} />
      <div className="container mx-auto px-4 py-8">
        <Breadcrumbs items={breadcrumbItems} />
        <header className="mb-6">
          <h1 className="text-3xl font-bold tracking-tight">{category.name}</h1>
        </header>

        <ProductGrid products={products} />

        {category.description ? (
          // Security: merchant-authored category HTML, sanitized via
          // `sanitizeHtml` (isomorphic-dompurify) before injecting.
          <div
            className="prose prose-neutral dark:prose-invert mt-12 max-w-none border-t pt-8"
            dangerouslySetInnerHTML={{ __html: sanitizeHtml(category.description) }}
          />
        ) : null}
      </div>
    </>
  );
}
