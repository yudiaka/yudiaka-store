/**
 * Blog listing page — fetches published posts from the Brainerce blog API.
 *
 * Merchants manage posts in the Brainerce dashboard under Sell → Blog.
 * The storefront renders them here. Each post links to /blog/[slug].
 *
 * Posts are only visible when status=PUBLISHED and publishedAt <= NOW().
 * Category and tag filtering available via query params.
 *
 * One implementation for single- and multi-language stores: `locale` exists only
 * under the `[locale]` segment and is `undefined` otherwise. Every string comes
 * from the `seo` / `blog` message namespaces in the request locale; none is a
 * `locale === 'he'` ternary, which gave every third language English.
 */
import * as React from 'react';
import { getRequestLocale } from '@/core/lib/request-locale';
import type { Metadata } from 'next';
import { Link } from '@/core/lib/navigation';
import { CdnImage as Image } from '@/ui/shared/cdn-image';

import { defaultLocale } from '@/i18n';
import { getServerClient } from '@/core/lib/brainerce.server';
import { localePath } from '@/core/lib/locale-path';
import { getServerNamespace } from '@/core/lib/server-messages';

type PageProps = {
  params: Promise<{ locale?: string }>;
  searchParams: Promise<{ category?: string; tag?: string; page?: string }>;
};

/** `/blog` plus whichever of category / tag / page apply, in a fixed order. */
function blogHref(
  locale: string | undefined,
  query: { category?: string; tag?: string; page?: number }
): string {
  const params = new URLSearchParams();
  if (query.category) params.set('category', query.category);
  if (query.tag) params.set('tag', query.tag);
  if (query.page && query.page > 1) params.set('page', String(query.page));
  const qs = params.toString();
  return `${localePath(locale, '/blog')}${qs ? `?${qs}` : ''}`;
}

// The canonical is set here because the root layout no longer sets one: a
// layout-level canonical is inherited by every page without its own, and this
// page used to tell Google it was a duplicate of the homepage. Each page of the
// list is its own canonical (`?page=2` is not a copy of page 1).
export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const { category, tag, page: pageParam } = await searchParams;
  const seo = await getServerNamespace('seo', locale);
  return {
    title: seo.blog ?? '',
    description: seo.blogDescription ?? '',
    alternates: {
      canonical: blogHref(locale, { category, tag, page: Number(pageParam ?? '1') || 1 }),
    },
  };
}

export default async function BlogListPage({ params, searchParams }: PageProps) {
  await params;
  // The page language comes from the URL (/en/... → English), resolved by the middleware.
  const locale: string = await getRequestLocale();
  const { category, tag, page: pageParam } = await searchParams;
  const page = Number(pageParam ?? '1') || 1;

  const client = await getServerClient(locale);
  const [{ data: posts, meta }, seo, strings] = await Promise.all([
    client.blog
      .getPosts({ category, tag, page, limit: 12 })
      .catch(() => ({ data: [], meta: { page: 1, limit: 12, total: 0, totalPages: 1 } })),
    getServerNamespace('seo', locale),
    getServerNamespace('blog', locale),
  ]);
  const dateLocale = locale ?? defaultLocale;

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <h1 className="mb-8 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
        {seo.blog}
      </h1>

      {posts.length === 0 ? (
        <p className="text-muted-foreground">{strings.empty}</p>
      ) : (
        <>
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {posts.map((post) => {
              const postHref = localePath(locale, `/blog/${encodeURIComponent(post.slug)}`);
              return (
                <article
                  key={post.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-border/60 bg-card shadow-sm transition-shadow hover:shadow-md"
                >
                  {post.coverImageUrl && (
                    <Link href={postHref} tabIndex={-1}>
                      <div className="relative aspect-[16/9] overflow-hidden">
                        <Image
                          src={post.coverImageUrl}
                          alt={post.coverImageAlt ?? post.title}
                          fill
                          className="object-cover transition-transform duration-300 group-hover:scale-105"
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                        />
                      </div>
                    </Link>
                  )}

                  <div className="flex flex-1 flex-col gap-3 p-5">
                    {/* Category badge */}
                    {post.category && (
                      <span className="w-fit rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                        {post.category}
                      </span>
                    )}

                    {/* Title */}
                    <Link href={postHref}>
                      <h2 className="line-clamp-2 text-lg font-semibold leading-snug text-foreground hover:text-primary transition-colors">
                        {post.title}
                      </h2>
                    </Link>

                    {/* Excerpt */}
                    {post.excerpt && (
                      <p className="line-clamp-3 text-sm text-muted-foreground leading-relaxed">
                        {post.excerpt}
                      </p>
                    )}

                    {/* Meta: author + date */}
                    <div className="mt-auto flex items-center gap-2 pt-2 text-xs text-muted-foreground">
                      {post.author && <span>{post.author}</span>}
                      {post.author && post.publishedAt && <span>·</span>}
                      {post.publishedAt && (
                        <time dateTime={post.publishedAt}>
                          {new Date(post.publishedAt).toLocaleDateString(dateLocale, {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </time>
                      )}
                    </div>

                    <Link
                      href={postHref}
                      className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                    >
                      {strings.readMore}
                      <span aria-hidden="true" className="rtl:rotate-180">
                        →
                      </span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          {meta.totalPages > 1 && (
            <nav className="mt-10 flex items-center justify-center gap-4">
              {page > 1 && (
                <Link
                  href={blogHref(locale, { category, tag, page: page - 1 })}
                  className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted transition-colors"
                >
                  {strings.previous}
                </Link>
              )}
              <span className="text-sm text-muted-foreground">
                {page} / {meta.totalPages}
              </span>
              {page < meta.totalPages && (
                <Link
                  href={blogHref(locale, { category, tag, page: page + 1 })}
                  className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted transition-colors"
                >
                  {strings.next}
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </main>
  );
}
