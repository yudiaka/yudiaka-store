import type { Metadata } from 'next';
import { getRequestLocale } from '@/core/lib/request-locale';
import { notFound, permanentRedirect } from 'next/navigation';
import { BrainerceError } from 'brainerce';
import { getServerClient, fetchStoreInfo, getTagBySlugOnce } from '@/core/lib/brainerce.server';
import { getRegionId } from '@/core/lib/region.server';
import { localePath } from '@/core/lib/locale-path';
import { getServerNamespace } from '@/core/lib/server-messages';
import { decodeSlug } from '@/core/lib/utils';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';
import { CdnImage } from '@/ui/shared/cdn-image';
import { ProductGrid } from '@/ui/product/product-grid';

type Props = {
  params: Promise<{ slug: string; locale?: string }>;
};

/**
 * Tag landing page: every published product carrying one tag ("summer-2026", "gift-ideas"). A tag has a name and an
 * optional image and no description, so the meta description is the tag name itself. Products come from getProducts,
 * so this page is one metadata read + one listing read.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  try {
    const [tag, storeInfo] = await Promise.all([
      getTagBySlugOnce(locale, slug),
      fetchStoreInfo(locale),
    ]);
    const canonicalSlug = tag.slug || slug;
    // `localePath`, not `/${locale}/...`: the default locale arrives as a real
    // `params.locale` too, and its prefixed URL is the one the middleware
    // 308-redirects away, so a canonical built that way names a redirecting URL.
    const canonicalPath = localePath(locale, `/tag/${canonicalSlug}`);

    // hreflang: tag URLs use the same slug across locales (only the locale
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
                ? `${baseUrl}/tag/${canonicalSlug}`
                : `${baseUrl}/${loc}/tag/${canonicalSlug}`,
            ]),
            ['x-default', `${baseUrl}/tag/${canonicalSlug}`],
          ])
        : undefined;

    return {
      title: tag.name,
      description: tag.name,
      alternates: {
        canonical: canonicalPath,
        ...(hreflangLanguages ? { languages: hreflangLanguages } : {}),
      },
      // `siteName` repeated: this object replaces the root layout's, not merges.
      openGraph: {
        title: tag.name,
        description: tag.name,
        ...(storeInfo?.name ? { siteName: storeInfo.name } : {}),
        type: 'website',
        images: tag.image ? [{ url: tag.image, alt: tag.name }] : [],
      },
      twitter: {
        card: tag.image ? 'summary_large_image' : 'summary',
        title: tag.name,
        description: tag.name,
        images: tag.image ? [tag.image] : [],
      },
    };
  } catch (err) {
    if (err instanceof BrainerceError && err.statusCode === 404) {
      const seo = await getServerNamespace('seo', locale);
      return { title: seo.tagNotFound ?? '' };
    }
    // Anything else (channel origin rejection, network failure) hits the page
    // render below too and surfaces there — don't stamp a misleading title.
    return {};
  }
}

export default async function TagPage({ params }: Props) {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  const client = await getServerClient(locale);

  // Only a genuine 404 becomes a storefront 404; a 403 from the channel's
  // origin check or a network failure must surface as the error it is, not
  // masquerade as a missing tag (or an empty one).
  const tag = await getTagBySlugOnce(locale, slug).catch((err: unknown) => {
    if (err instanceof BrainerceError && err.statusCode === 404) return null;
    throw err;
  });
  if (!tag) {
    // The slug may have been RENAMED in the dashboard: the platform records the old one. 301 it to
    // the current slug so inbound links and ranking carry over; a genuine unknown is the 404.
    //
    // ⛔ Structural on purpose: `resolveSlugRedirect` accepts 'tag' only from SDK 3.33.0, while the
    // scaffolder's floor is lower (versions.ts). On an older SDK the method still exists and sends the
    // type unchanged, the API answers "no redirect" and this falls through to the 404 as before.
    // Remove the cast (and keep the `.catch`) once the floor is >= 3.33.0.
    const redirect = await (
      client as unknown as {
        resolveSlugRedirect(
          entityType: 'tag',
          slug: string
        ): Promise<{ currentSlug: string } | null>;
      }
    )
      .resolveSlugRedirect('tag', slug)
      .catch(() => null);
    if (redirect) {
      permanentRedirect(localePath(locale, `/tag/${redirect.currentSlug}`));
    }
    notFound();
  }

  // The listing endpoint owns pagination/FX/publish gating, and filters by the tag's ID (never the slug).
  // `regionId` on the listing read too: a tag grid that prices in the default region while the product
  // page prices in the buyer's is worse than neither doing it. Resolves to undefined on a single-region
  // store, which makes this call byte-identical to what it was.
  const { data: products } = await client.getProducts({
    tags: [tag.id],
    limit: 48,
    regionId: await getRegionId(),
  });

  return (
    <div className="container mx-auto px-4 py-8">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        {tag.image ? (
          <CdnImage
            src={tag.image}
            alt={tag.name}
            width={96}
            height={96}
            className="h-24 w-24 shrink-0 rounded-md object-cover"
          />
        ) : null}
        <h1 className="text-3xl font-bold tracking-tight">{tag.name}</h1>
      </header>

      <ProductGrid products={products} />
    </div>
  );
}
