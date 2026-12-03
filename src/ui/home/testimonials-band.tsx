'use client';

/**
 * Social-proof band — the store's best-rated products, from real review data.
 *
 * Never invent testimonials. A storefront that ships hardcoded quotes and star
 * ratings is publishing fake reviews under the merchant's name, which is illegal
 * in most markets. This section renders only what shoppers actually left, and
 * auto-hides entirely until someone has reviewed something, and while the
 * merchant has reviews switched off.
 *
 * `avgRating` / `reviewCount` already ride on the products the page loaded, so
 * this costs no extra request.
 */
import type { Product } from 'brainerce';
import { Link } from '@/core/lib/navigation';
import { useTranslations } from '@/core/lib/translations';
import { useReviewsEnabled } from '@/core/hooks/use-reviews-enabled';
import { IconStar } from '@/ui/shared/icons';

const MAX_SHOWN = 3;

export function TestimonialsBand({ products }: { products: Product[] }) {
  const t = useTranslations('home');
  const reviewsOn = useReviewsEnabled();

  const rated = products
    .filter((p) => (p.reviewCount ?? 0) > 0 && (p.avgRating ?? 0) > 0)
    .sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0))
    .slice(0, MAX_SHOWN);

  // Nothing reviewed yet — show nothing rather than filling the gap with fiction.
  // Also nothing while the merchant has reviews switched off: the ratings are
  // still stored, but the store is not showing reviews, so quoting them here
  // would advertise something a shopper cannot open.
  if (!reviewsOn || rated.length === 0) return null;

  return (
    <section className="section-pad wash-sand">
      <div className="container-page">
        <div className="mb-8 max-w-xl lg:mb-10">
          <span className="eyebrow">{t('ratedEyebrow')}</span>
          <h2 className="text-4xl sm:text-5xl">{t('ratedTitle')}</h2>
        </div>

        <ul className="grid gap-4 sm:gap-6 lg:grid-cols-3">
          {rated.map((product) => {
            const rating = product.avgRating ?? 0;
            const rounded = Math.round(rating);

            return (
              <li key={product.id}>
                <Link
                  // `slug` is optional on Product; fall back to the id the way
                  // the hero does, so a product without one still links somewhere.
                  href={`/products/${product.slug || product.id}`}
                  className="card card-hover flex h-full flex-col gap-4 p-6"
                >
                  <span
                    className="inline-flex text-primary"
                    aria-label={t('ratedStars', { rating: rating.toFixed(1) })}
                  >
                    {[1, 2, 3, 4, 5].map((s) => (
                      <IconStar key={s} size={16} filled={s <= rounded} />
                    ))}
                  </span>

                  <p className="flex-1 text-lg font-semibold leading-7 text-foreground">
                    {product.name}
                  </p>

                  <p className="border-t pt-4 text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">{rating.toFixed(1)}</span>
                    {' · '}
                    {t('ratedCount', { count: String(product.reviewCount ?? 0) })}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
