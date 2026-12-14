import type { MetadataRoute } from 'next';
import {
  getBlogSitemapEntries,
  getCategorySitemapEntries,
  getProductSitemapEntries,
} from 'brainerce';
import { getServerClient } from '@/core/lib/brainerce.server';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';

// A spread, not a typed property: a store scaffolded against an SDK older than 3.31.0 must still type-check
// (the option is ignored there). Do not turn it into an inline `onTruncated:` property.
const SITEMAP_TRUNCATION_LOG = {
  onTruncated: ({ emitted, catalogTotal }: { emitted: number; catalogTotal: number }) =>
    console.error(
      `[sitemap] ${emitted} of ${catalogTotal} products fit one sitemap file; the rest are NOT listed. ` +
        'Split the products into shards (getProductSitemapShardCount, getProductSitemapEntries with { shard }).'
    ),
};

// Brand and tag landing pages (`/brand/<slug>`, `/tag/<slug>`, SDK 3.33.0 and newer; the SDK has no sitemap helper for them,
// unlike categories). Same URL shape as `getCategorySitemapEntries`: the default locale unprefixed, every other locale
// prefixed, the SAME slug in all of them. A row without a slug has no page and is skipped. `slug` is read structurally
// because an SDK older than 3.33.0 does not declare it on these rows (a store scaffolded on one still has to type-check),
// and there every row simply reads as slug-less.
// Capped on purpose: a catalog can carry hundreds of tags, and every one is a thin listing page that multiplies by the
// number of languages inside the 45,000-URL limit of one sitemap file.
const MAX_BRAND_TAG_ENTRIES = 1000;

function taxonomySitemapEntries(
  rows: ReadonlyArray<object>,
  basePath: '/brand' | '/tag',
  opts: { baseUrl: string; locales: string[] | undefined; defaultLoc: string }
): MetadataRoute.Sitemap {
  const nonDefaultLocales = opts.locales?.filter((loc) => loc !== opts.defaultLoc) ?? [];
  const entries: MetadataRoute.Sitemap = [];
  for (const row of rows) {
    const slug = (row as { slug?: string | null }).slug;
    if (!slug) continue;
    if (entries.length >= MAX_BRAND_TAG_ENTRIES) {
      console.error(
        `[sitemap] ${basePath} pages past the first ${MAX_BRAND_TAG_ENTRIES} are NOT listed.`
      );
      break;
    }
    entries.push({
      url: `${opts.baseUrl}${basePath}/${slug}`,
      changeFrequency: 'daily',
      priority: 0.7,
    });
    for (const loc of nonDefaultLocales) {
      entries.push({
        url: `${opts.baseUrl}/${loc}${basePath}/${slug}`,
        changeFrequency: 'daily',
        priority: 0.6,
      });
    }
  }
  return entries;
}

/**
 * URLs of the category pages that hold at least one product, directly or in a sub-category.
 * Null when the counts cannot be read, so the caller falls back to listing every category.
 */
async function nonEmptyCategoryPaths(
  client: Awaited<ReturnType<typeof getServerClient>>,
  baseUrl: string
): Promise<Set<string> | null> {
  try {
    const { categories } = await client.getCategories();
    type Node = (typeof categories)[number];
    const counts = new Map<string, number>();
    const all: Node[] = [];
    const walk = (nodes: Node[]) => {
      for (const node of nodes) {
        all.push(node);
        walk(node.children ?? []);
      }
    };
    walk(categories);
    await Promise.all(
      all.map(async (node) => {
        if (!node.slug) return;
        const detail = await client.getCategoryBySlug(node.slug).catch(() => null);
        counts.set(node.slug, detail?.productCount ?? 0);
      })
    );
    const hasProducts = (node: Node): boolean =>
      (node.slug ? (counts.get(node.slug) ?? 0) > 0 : false) ||
      (node.children ?? []).some(hasProducts);
    const urls = new Set<string>();
    for (const node of all) {
      if (node.slug && hasProducts(node)) urls.add(`${baseUrl}/category/${node.slug}`);
    }
    return urls;
  } catch {
    return null;
  }
}

/**
 * Storefront sitemap: static pages + every published product, category,
 * brand, tag, blog post, and merchant-authored content page.
 *
 * Products MUST go through `getProductSitemapEntries` — the public listing
 * API clamps `limit` to 100, so a naive `getProducts({ limit: 1000 })` call
 * silently truncates the sitemap for any store with more than 100 products.
 * The helper uses a dedicated lightweight endpoint and walks its pages (5000 products a call), so a store of
 * any size gets its products, up to the 45,000-URL limit of ONE sitemap file (products x languages). A store
 * past that limit needs `shard` (SDK 3.31.0: `getProductSitemapShardCount`, `getProductSitemapEntries(..., { shard })`);
 * `onTruncated` says so in the server log instead of dropping products without anyone noticing.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = await getCanonicalSiteUrl();

  const client = await getServerClient();
  const storeInfo = await client.getStoreInfo().catch(() => null);
  const supportedLocales = storeInfo?.i18n?.supportedLocales ?? [];
  const defaultLoc = storeInfo?.i18n?.defaultLocale ?? storeInfo?.language ?? '';
  // This storefront has no /<locale>/ routes (no [locale] segment), so every non-default language URL is a 404.
  // List only the default language until locale routing exists; add a code here once its pages really serve.
  const SITEMAP_LOCALES: string[] = ['en'];
  const listedLocales = supportedLocales.filter((loc) => loc === defaultLoc || SITEMAP_LOCALES.includes(loc));
  const isMultiLocale = listedLocales.length > 1;
  const locales = isMultiLocale ? listedLocales : undefined;

  // Indexable static routes. Cart/checkout/account/login are noindex — never
  // list them here.
  const staticPaths: Array<{ path: string; priority: number }> = [
    { path: '/', priority: 1 },
    { path: '/products', priority: 0.9 },
    { path: '/faq', priority: 0.5 },
    { path: '/contact', priority: 0.5 },
    { path: '/cancel', priority: 0.3 },
    { path: '/terms', priority: 0.3 },
    { path: '/privacy', priority: 0.3 },
    { path: '/shipping-returns', priority: 0.4 },
    { path: '/accessibility', priority: 0.3 },
  ];
  const staticPages: MetadataRoute.Sitemap = (isMultiLocale ? listedLocales : ['']).flatMap(
    (loc) => {
      const prefix = !isMultiLocale || loc === defaultLoc ? '' : `/${loc}`;
      return staticPaths.map(({ path, priority }) => ({
        url: `${baseUrl}${prefix}${path === '/' ? (prefix ? '' : '/') : path}`,
        lastModified: new Date(),
        priority,
      }));
    }
  );

  // Each section fails independently to an empty list — a transient API error
  // on one content type must not blank the whole sitemap.
  const [productPages, categoryPages, brandPages, tagPages, blogPages, contentPages] =
    await Promise.all([
      getProductSitemapEntries(client, {
        siteUrl: baseUrl,
        locales,
        defaultLocale: defaultLoc,
        ...SITEMAP_TRUNCATION_LOG,
      }).catch((error) => {
        console.error('[sitemap] products section left out:', error);
        return [];
      }),
      // Category (collection) pages — the highest-value organic-SEO surface;
      // must be crawlable so they can rank for broad research-intent queries.
      getCategorySitemapEntries(client, {
        siteUrl: baseUrl,
        locales,
        defaultLocale: defaultLoc,
      }).catch(() => []),
      // Brand and tag landing pages: a rename keeps the old URL working (301), so only the current slug is listed.
      client
        .getBrands()
        .then(({ brands }) =>
          taxonomySitemapEntries(brands, '/brand', { baseUrl, locales, defaultLoc })
        )
        .catch(() => []),
      client
        .getTags()
        .then(({ tags }) => taxonomySitemapEntries(tags, '/tag', { baseUrl, locales, defaultLoc }))
        .catch(() => []),
      // Blog posts — the SEO Autopilot (and manual publishes) must be
      // discoverable; missing blog entries = articles never get crawled.
      getBlogSitemapEntries(client, {
        siteUrl: baseUrl,
        locales,
        defaultLocale: defaultLoc,
      }).catch(() => []),
      // Merchant-authored content pages (About, policies, …) at /pages/{slug}.
      client.content.page
        .list()
        .then((pages) =>
          pages.flatMap((page) => {
            const slug = (page.data as { slug?: string }).slug;
            if (!slug) return [];
            return [
              {
                url: `${baseUrl}/pages/${slug}`,
                lastModified: page.updatedAt ? new Date(page.updatedAt) : undefined,
                priority: 0.5,
              },
            ];
          })
        )
        .catch(() => []),
    ]);

  // Leave out categories that have no products (in themselves or below them): an empty listing page is thin
  // content that dilutes the pages that do sell something.
  const nonEmptyCategoryUrls = await nonEmptyCategoryPaths(client, baseUrl);
  const listedCategoryPages = nonEmptyCategoryUrls
    ? categoryPages.filter((entry) => nonEmptyCategoryUrls.has(entry.url))
    : categoryPages;

  return [
    ...staticPages,
    ...productPages,
    ...listedCategoryPages,
    ...brandPages,
    ...tagPages,
    ...blogPages,
    ...contentPages,
  ];
}
