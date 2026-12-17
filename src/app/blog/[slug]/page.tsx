/**
 * Blog post detail page — renders a single published blog post by its slug.
 *
 * - Fetches the post from the Brainerce SDK (returns null on 404)
 * - Generates full SEO metadata (title, description, OG image)
 * - Injects Article JSON-LD for Google rich snippets
 * - Body HTML is sanitized before rendering
 *
 * One implementation for single- and multi-language stores: `locale` exists only
 * under the `[locale]` segment and is `undefined` otherwise. Every string comes
 * from the `blog` message namespace in the request locale; none is a
 * `locale === 'he'` ternary, which gave every third language English and forced
 * `dir="ltr"` onto Arabic.
 *
 * Security: always pass blog content through sanitizeHtml before dangerouslySetInnerHTML.
 */
import * as React from 'react';
import { getRequestLocale } from '@/core/lib/request-locale';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { Link } from '@/core/lib/navigation';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import { ArticleJsonLd } from '@/components/seo/article-json-ld';
import { getCanonicalSiteUrl } from '@/core/lib/site-url';

import { defaultLocale } from '@/i18n';
import { getServerClient, fetchStoreInfo, getBlogPostOnce } from '@/core/lib/brainerce.server';
import { localizeStoreInfo, shareImage } from '@/core/lib/localize-store-info';
import { localePath } from '@/core/lib/locale-path';
import { getServerNamespace } from '@/core/lib/server-messages';
import { sanitizeHtml } from '@/core/lib/sanitize';
import { decodeSlug } from '@/core/lib/utils';

type PageProps = {
  params: Promise<{ locale?: string; slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  const [post, storeInfo] = await Promise.all([
    getBlogPostOnce(locale, slug).catch(() => null),
    fetchStoreInfo(locale),
  ]);
  if (!post) return { title: slug };

  // Canonical + hreflang. Blog URLs use the same slug across locales (only
  // the locale prefix changes) — the same convention getBlogSitemapEntries
  // emits, so the alternates always match real, crawlable URLs.
  const supportedLocales = storeInfo?.i18n?.supportedLocales ?? [];
  const defaultLoc = storeInfo?.i18n?.defaultLocale ?? storeInfo?.language ?? '';
  const SITE_URL = await getCanonicalSiteUrl();
  const canonicalPath = localePath(locale, `/blog/${post.slug}`);
  const hreflangLanguages =
    supportedLocales.length > 1
      ? Object.fromEntries([
          ...supportedLocales.map((loc) => [
            loc,
            loc === defaultLoc
              ? `${SITE_URL}/blog/${post.slug}`
              : `${SITE_URL}/${loc}/blog/${post.slug}`,
          ]),
          ['x-default', `${SITE_URL}/blog/${post.slug}`],
        ])
      : undefined;

  return {
    title: post.seoTitle ?? post.title,
    description: post.seoDescription ?? post.excerpt,
    alternates: {
      canonical: canonicalPath,
      ...(hreflangLanguages ? { languages: hreflangLanguages } : {}),
    },
    // `openGraph` replaces the root layout's object wholesale rather than merging
    // into it, so `siteName` is repeated here.
    openGraph: {
      title: post.seoTitle ?? post.title,
      description: post.seoDescription ?? post.excerpt ?? undefined,
      ...(storeInfo?.name ? { siteName: storeInfo.name } : {}),
      type: 'article',
      publishedTime: post.publishedAt ?? undefined,
      authors: post.author ? [post.author] : undefined,
      images: post.ogImageUrl
        ? [{ url: post.ogImageUrl }]
        : post.coverImageUrl
          ? [{ url: post.coverImageUrl }]
            : locale === 'en' ? shareImage(locale).images : undefined,
    },
  };
}

export default async function BlogPostPage({ params }: PageProps) {
  const { slug: rawSlug } = await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const slug = decodeSlug(rawSlug);
  const client = await getServerClient(locale);
  const [post, storeInfo] = await Promise.all([
    // getPost returns null only on a genuine 404; any other API failure (a
    // 403 from the channel's origin check, a network error) throws and
    // surfaces as the error it is instead of masquerading as a missing post.
    getBlogPostOnce(locale, slug),
    client
      .getStoreInfo()
      .then((info) => localizeStoreInfo(info, locale))
      .catch(() => null),
  ]);
  if (!post) {
    // The slug may have been renamed — 301 to the current slug so the old
    // URL keeps its ranking; genuine unknowns fall through to the 404 page.
    // Default locale stays unprefixed (matches the sitemap/hreflang convention).
    const redirect = await client.resolveSlugRedirect('blog', slug);
    if (redirect) {
      permanentRedirect(localePath(locale, `/blog/${redirect.currentSlug}`));
    }
    notFound();
  }

  const [SITE_URL, strings, seo] = await Promise.all([
    getCanonicalSiteUrl(),
    getServerNamespace('blog', locale),
    getServerNamespace('seo', locale),
  ]);
  // The same URL the canonical tag names (locale prefix included), so the
  // Article JSON-LD cannot point at a different page than the page declares.
  const articleUrl = `${SITE_URL}${localePath(locale, `/blog/${post.slug}`)}`;
  const breadcrumbs = [
    { name: seo.home ?? '', url: `${SITE_URL}${localePath(locale, '/')}` },
    { name: seo.blog ?? '', url: `${SITE_URL}${localePath(locale, '/blog')}` },
    { name: post.title, url: articleUrl },
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 lg:px-8">
      <ArticleJsonLd
        post={post}
        url={articleUrl}
        organizationName={storeInfo?.name}
        breadcrumbs={breadcrumbs}
      />

      {/* Back link */}
      <Link
        href={localePath(locale, '/blog')}
        className="text-muted-foreground hover:text-foreground mb-6 inline-flex items-center gap-1 text-sm transition-colors"
      >
        <span aria-hidden="true" className="rtl:rotate-180">
          ←
        </span>
        {strings.backToBlog}
      </Link>

      {/* Category */}
      {post.category && (
        <div className="mb-3">
          <span className="bg-primary/10 text-primary rounded-full px-3 py-1 text-xs font-medium">
            {post.category}
          </span>
        </div>
      )}

      {/* Title */}
      <h1 className="text-foreground mb-4 text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
        {post.title}
      </h1>

      {/* Meta row: author + date + tags */}
      <div className="text-muted-foreground border-border mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-b pb-6 text-sm">
        {post.author && <span className="text-foreground font-medium">{post.author}</span>}
        {post.publishedAt && (
          <time dateTime={post.publishedAt}>
            {new Date(post.publishedAt).toLocaleDateString(locale ?? defaultLocale, {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </time>
        )}
        {post.tags && post.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="bg-muted text-muted-foreground rounded-md px-2 py-0.5 text-xs"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Cover image */}
      {post.coverImageUrl && (
        <div className="mb-8 overflow-hidden rounded-xl">
          <Image
            src={post.coverImageUrl}
            alt={post.coverImageAlt ?? post.title}
            width={800}
            height={450}
            className="w-full object-cover"
            priority
          />
        </div>
      )}

      {/* Excerpt */}
      {post.excerpt && (
        <p className="text-muted-foreground border-primary/40 mb-6 border-s-2 ps-4 text-lg font-light italic leading-relaxed">
          {post.excerpt}
        </p>
      )}

      {/* Body */}
      <div
        className="prose prose-neutral dark:prose-invert max-w-none"
        dangerouslySetInnerHTML={{ __html: sanitizeHtml(post.content) }}
      />
    </main>
  );
}
