import type { ProductReview } from 'brainerce';
import { getServerClient } from '@/core/lib/brainerce.server';
import { isReviewsDisabledError } from '@/core/lib/reviews-disabled';
import { CdnImage } from '@/ui/shared/cdn-image';

import { defaultLocale } from '@/i18n';
import { getServerNamespace } from '@/core/lib/server-messages';

import { ReviewForm } from './review-form';
import { IconStar } from '@/ui/shared/icons';

// Server component — it renders before any client i18n context exists, so the
// wrapper strings (title / empty state / verified badge) are read straight
// from the `reviews` namespace in messages/, keyed by the store locale.
type ReviewStrings = Record<string, string>;

async function getReviewStrings(locale: string | undefined): Promise<ReviewStrings> {

  return getServerNamespace('reviews', locale);

}

interface ReviewsSectionProps {
  productId: string;
  initialReviews?: ProductReview[];
  /**
   * REQUIRED on purpose (pass `locale={locale}` from the route, or `undefined` on a
   * single-language store). It used to be optional with a default, so a caller that
   * forgot it compiled fine and silently rendered this block in the default language.
   */
  locale: string | undefined;
  /** Where to send users back to after submit (defaults to the current product URL). */
  returnUrl?: string;
}

/**
 * Renders the visible reviews for a product plus a submit form.
 *
 * Server component — fetches with the SDK on the server so reviews are in
 * the initial HTML payload (good for SEO; JSON-LD on the same page already
 * carries `aggregateRating` when reviewCount > 0).
 */
export async function ReviewsSection({
  productId,
  initialReviews,
  locale,
}: ReviewsSectionProps) {
  const t = await getReviewStrings(locale ?? defaultLocale);
  let reviews: ProductReview[] = initialReviews ?? [];

  if (!initialReviews) {
    try {
      const result = await (await getServerClient()).listProductReviews(productId, { page: 1, limit: 20, sort: 'photos_first' });
      reviews = result.data;
    } catch (err) {
      // The merchant switched reviews off: this store collects none, so render
      // nothing (no heading, no "no reviews yet", no form). Any other failure
      // (network, 5xx) is not "off": render the form with an empty list.
      if (isReviewsDisabledError(err)) return null;
      reviews = [];
    }
  }

  const avg =
    reviews.length > 0
      ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
      : null;

  return (
    <section aria-labelledby="reviews-heading" className="border-t bg-secondary/40">
      <div className="container-narrow grid gap-10 py-14 lg:grid-cols-3 lg:py-16">
        {/* Summary column */}
        <div>
          <h2 id="reviews-heading" className="text-2xl sm:text-3xl">
            {t.title}
          </h2>
          {avg !== null && (
            <p className="mt-4 flex items-center gap-3">
              <span className="font-display text-4xl text-foreground">{avg}</span>
              <span className="inline-flex flex-col gap-1">
                <Stars rating={Math.round(avg)} />
                <span className="text-xs text-muted-foreground">
                  ({reviews.length})
                </span>
              </span>
            </p>
          )}

          {/* Submit / edit form */}
          <div className="card mt-6 p-5">
            <ReviewForm productId={productId} />
          </div>
        </div>

        {/* Review list */}
        <div className="lg:col-span-2">
          {reviews.length === 0 ? (
            <div className="card flex h-full min-h-40 flex-col items-center justify-center gap-2 p-8 text-center">
              <Stars rating={0} />
              <p className="font-medium text-foreground">{t.beFirst ?? t.noReviews}</p>
              <p className="text-sm text-muted-foreground">{t.noReviews}</p>
            </div>
          ) : (
            <ul className="space-y-4">
              {reviews.map((review) => (
                <ReviewCard key={review.id} review={review} verifiedLabel={t.verifiedPurchase} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function ReviewCard({ review, verifiedLabel }: { review: ProductReview; verifiedLabel: string }) {
  return (
    <li>
      <article className="card p-5">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Stars rating={review.rating} />
          <span className="text-sm font-semibold text-foreground">{review.authorName}</span>
          {review.verifiedPurchase && <span className="badge-soft">{verifiedLabel}</span>}
          <time
            dateTime={review.createdAt}
            className="ms-auto text-xs text-muted-foreground"
          >
            {new Date(review.createdAt).toLocaleDateString()}
          </time>
        </header>
        {review.body && (
          <p className="mt-3 whitespace-pre-line break-words text-sm leading-6 text-foreground">
            {review.body}
          </p>
        )}
        <ReviewPhotos review={review} />
      </article>
    </li>
  );
}

/**
 * Photos the reviewer attached. `review.images` is always an array and already
 * carries only what shoppers are allowed to see, so there is nothing to filter.
 *
 * The intrinsic width/height come back from the API — passing them through is
 * what stops the page jumping as the photos load.
 */
function ReviewPhotos({ review }: { review: ProductReview }) {
  if (review.images.length === 0) return null;

  return (
    <ul className="mt-3 flex flex-wrap gap-2">
      {review.images.map((image) => (
        <li key={image.id}>
          <a href={image.url} target="_blank" rel="noopener noreferrer">
            <CdnImage
              src={image.thumbnailUrl ?? image.url}
              alt=""
              width={image.width ?? 96}
              height={image.height ?? 96}
              className="h-24 w-24 rounded-md border object-cover"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <span aria-label={`${rating} of 5 stars`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          aria-hidden="true"
          className={n <= rating ? 'text-primary' : 'text-border'}
        >
          <IconStar size={16} filled={n <= rating} />
        </span>
      ))}
    </span>
  );
}
