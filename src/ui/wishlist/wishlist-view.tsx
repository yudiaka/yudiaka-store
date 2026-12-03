'use client';

import { Link, SmartLink } from '@/core/lib/navigation';
import { useWishlistPage } from '@/core/hooks/use-wishlist-page';
import { ProductGrid } from '@/ui/product/product-grid';
import { Skeleton } from '@/components/ui/skeleton';
import { useTranslations } from '@/core/lib/translations';
import { IconArrowEnd, IconBag, IconHeart, IconX } from '@/ui/shared/icons';

/**
 * The wishlist page: the shopper's saved products, newest first.
 *
 * Same four-state pattern as the cart page. `status` decides what to draw:
 *   loading  a skeleton, never a spinner and never the empty state
 *   error    the list could not be loaded: says so, with a way out. NEVER drawn as empty
 *   empty    the ONLY state that says "nothing saved yet"; designed, not a bare sentence
 *   ready    the products through the shared ProductGrid (each card keeps its heart, so
 *            tapping it takes the product off the list)
 *
 * A guest's list lives in this browser only, and the page says so in one line that does
 * not block anything.
 */
export function WishlistView() {
  const t = useTranslations('wishlist');
  const {
    status,
    products,
    isMember,
    retry,
    canAddToCart,
    addAllToCart,
    addingAll,
    addAllResult,
    dismissAddAllResult,
  } = useWishlistPage();

  if (status === 'loading') {
    return (
      <section
        role="status"
        aria-busy="true"
        aria-label={t('loadingLabel')}
        className="container-narrow py-8 lg:py-12"
      >
        <Skeleton className="bg-secondary h-9 w-56 rounded-lg motion-reduce:animate-none" />
        <div
          className="mt-6 grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4 lg:gap-6"
          aria-hidden="true"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="card overflow-hidden">
              <Skeleton className="bg-secondary aspect-square w-full rounded-none motion-reduce:animate-none" />
              <div className="space-y-2 p-4">
                <Skeleton className="bg-secondary h-4 w-2/3 motion-reduce:animate-none" />
                <Skeleton className="bg-secondary h-4 w-1/3 motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (status === 'error') {
    return (
      <section className="container-narrow flex min-h-[60vh] items-center justify-center py-16">
        <div className="card flex w-full max-w-md flex-col items-center gap-3 px-8 py-14 text-center">
          <span className="bg-destructive/10 text-destructive flex h-16 w-16 items-center justify-center rounded-full">
            <IconHeart size={32} />
          </span>
          <h1 className="text-2xl sm:text-3xl">{t('loadErrorTitle')}</h1>
          <p role="alert" className="text-muted-foreground">
            {t('loadErrorBody')}
          </p>
          <button type="button" onClick={() => void retry()} className="btn-primary btn-md mt-3">
            {t('retry')}
          </button>
        </div>
      </section>
    );
  }

  if (status === 'empty') {
    return (
      <section className="container-narrow flex min-h-[60vh] items-center justify-center py-16">
        <div className="card flex w-full max-w-md flex-col items-center gap-3 px-8 py-14 text-center">
          <span className="bg-secondary text-primary flex h-16 w-16 items-center justify-center rounded-full">
            <IconHeart size={32} />
          </span>
          <h1 className="text-2xl sm:text-3xl">{t('emptyTitle')}</h1>
          <p className="text-muted-foreground">{t('emptySubtitle')}</p>
          <Link href="/products" className="btn-primary btn-md mt-3">
            {t('browseProducts')}
            <IconArrowEnd size={18} className="rtl-flip" />
          </Link>
        </div>
      </section>
    );
  }

  const anyAvailable = products.some(canAddToCart);
  const countLabel =
    products.length === 1
      ? t('itemCountOne')
      : t('itemCountOther', { count: String(products.length) });
  const resultText = addAllResult
    ? addAllResult.added === 0
      ? t('addAllNone')
      : addAllResult.skipped === 0
        ? t('addAllDone', { added: String(addAllResult.added) })
        : t(addAllResult.skipped === 1 ? 'addAllDoneSkippedOne' : 'addAllDoneSkippedOther', {
            added: String(addAllResult.added),
            skipped: String(addAllResult.skipped),
          })
    : '';

  return (
    <section className="container-narrow py-8 lg:py-12">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl sm:text-4xl">{t('title')}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{countLabel}</p>
        </div>
        <button
          type="button"
          onClick={() => void addAllToCart()}
          disabled={addingAll || !anyAvailable}
          className="btn-primary btn-md"
        >
          <IconBag size={18} />
          {addingAll ? t('addingAll') : t('addAllToCart')}
        </button>
      </div>

      {/* A guest's list lives in this browser. Said once, in a line, and never in the way. */}
      {!isMember && (
        <p className="text-muted-foreground mb-6 text-sm">
          {t('guestNote')}{' '}
          <SmartLink href="/login" className="text-primary font-semibold hover:underline">
            {t('guestLogin')}
          </SmartLink>
        </p>
      )}

      {/* What "add all" did. The region exists before the text does, so a screen reader announces it. */}
      <div role="status" aria-live="polite" className={resultText ? 'mb-6' : undefined}>
        {resultText && (
          <div className="card flex items-start justify-between gap-3 p-4 text-sm">
            <p className="text-foreground">{resultText}</p>
            <button
              type="button"
              onClick={dismissAddAllResult}
              aria-label={t('dismiss')}
              className="text-muted-foreground hover:text-foreground shrink-0"
            >
              <IconX size={16} />
            </button>
          </div>
        )}
      </div>

      <ProductGrid products={products} />
    </section>
  );
}
