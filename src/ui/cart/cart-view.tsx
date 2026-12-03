'use client';

import { useEffect, useRef, useState } from 'react';
import { formatPrice } from 'brainerce';
import { Link } from '@/core/lib/navigation';
import { useCartPage } from '@/core/hooks/use-cart-page';
import { useCart, useStoreInfo } from '@/core/providers/store-provider';
import { CartItem } from '@/ui/cart/cart-item';
import { CartUpgradeBanner } from '@/ui/cart/cart-upgrade-banner';
import { CartBundleOfferCard } from '@/ui/cart/cart-bundle-offer';
import { CartSummary } from '@/ui/cart/cart-summary';
import { CouponInput } from '@/ui/cart/coupon-input';
import { CartNudges } from '@/ui/cart/cart-nudges';
import { FreeShippingBar } from '@/ui/cart/free-shipping-bar';
import { ReservationCountdown } from '@/ui/cart/reservation-countdown';
import { CartRecommendationSection } from '@/ui/product/recommendation-section';
import { Skeleton } from '@/components/ui/skeleton';
import { getErrorCode } from '@/core/lib/add-to-cart-error';
import { useCurrency } from '@/core/lib/use-currency';
import { useTranslations } from '@/core/lib/translations';
import { cn } from '@/core/lib/utils';
import { IconBag, IconArrowEnd, IconShield, IconX } from '@/ui/shared/icons';

/**
 * Which `cart.*` sentence a failed cart write gets. Two refusals are permanent
 * (a retry cannot clear them) and get their own sentence; everything else is
 * the generic "your cart is back the way it was".
 */
function mutationErrorKey(error: Error): 'notEnoughStock' | 'itemUnavailable' | 'updateFailed' {
  const code = getErrorCode(error);
  if (code === 'INSUFFICIENT_STOCK') return 'notEnoughStock';
  if (code === 'PRODUCT_UNAVAILABLE') return 'itemUnavailable';
  return 'updateFailed';
}

/** Small ring spinner for "updating" and "waiting" states (static under reduced motion). */
function Ring({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'spin border-primary/25 border-t-primary inline-block h-4 w-4 shrink-0 rounded-full border-2',
        className
      )}
    />
  );
}

export function CartView() {
  const t = useTranslations('cart');
  const tp = useTranslations('productDetail');
  const { storeInfo } = useStoreInfo();
  const tc = useTranslations('common');
  const tr = useTranslations('reservation');
  const currency = useCurrency();
  const {
    cart,
    refreshCart,
    itemCount,
    cartRecs,
    upgrades,
    bundles,
    reservationExpired,
    selectedItemIds,
    selectedItems,
    toggleItemSelected,
    allSelected,
    setAllSelected,
    checkoutHref,
    canProceedToCheckout,
    onReservationExpired,
    proceedToCheckout,
    proceedingToCheckout,
  } = useCartPage();
  // Cart STATE. `status` is what decides what to draw: `cart === null` means
  // "loading" and "could not load" alike, and neither is an empty cart.
  const {
    status,
    hintCount,
    isSyncing,
    totalsStale,
    totals,
    mutationError,
    dismissMutationError,
    retry,
  } = useCart();

  // The in-page checkout button is far down the page on a phone; the sticky bar
  // below stands in for it until the real one scrolls into view.
  const summaryCtaRef = useRef<HTMLDivElement>(null);
  const [summaryCtaInView, setSummaryCtaInView] = useState(false);

  useEffect(() => {
    const el = summaryCtaRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setSummaryCtaInView(entry.isIntersecting),
      { rootMargin: '0px 0px -96px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [status]);

  // 1. No answer yet: a skeleton the size of the cart we remember, never a
  //    spinner and never the empty state.
  if (status === 'loading') {
    const rows = hintCount > 0 ? Math.min(hintCount, 4) : 2;
    return (
      <section
        role="status"
        aria-busy="true"
        aria-label={t('loadingLabel')}
        className="container-narrow py-8 lg:py-12"
      >
        <Skeleton className="bg-secondary h-9 w-56 rounded-lg motion-reduce:animate-none" />
        <div
          className="mt-6 grid grid-cols-1 items-start gap-8 lg:grid-cols-3 lg:gap-10"
          aria-hidden="true"
        >
          <ul className="card divide-y overflow-hidden lg:col-span-2">
            {Array.from({ length: rows }, (_, index) => (
              <li key={index} className="flex items-start gap-4 p-4 sm:p-5">
                <Skeleton className="bg-secondary h-20 w-20 shrink-0 rounded-lg motion-reduce:animate-none sm:h-24 sm:w-24" />
                <div className="flex-1 space-y-2.5">
                  <Skeleton className="bg-secondary h-4 w-2/3 motion-reduce:animate-none" />
                  <Skeleton className="bg-secondary h-3 w-1/3 motion-reduce:animate-none" />
                  <Skeleton className="bg-secondary h-9 w-28 rounded-full motion-reduce:animate-none" />
                </div>
                <Skeleton className="bg-secondary h-5 w-14 motion-reduce:animate-none" />
              </li>
            ))}
          </ul>
          <div className="card space-y-4 p-5 sm:p-6">
            <Skeleton className="bg-secondary h-5 w-32 motion-reduce:animate-none" />
            <Skeleton className="bg-secondary h-4 w-full motion-reduce:animate-none" />
            <Skeleton className="bg-secondary h-4 w-full motion-reduce:animate-none" />
            <Skeleton className="bg-secondary h-12 w-full rounded-full motion-reduce:animate-none" />
          </div>
        </div>
      </section>
    );
  }

  // 2. The load FAILED. This is not an empty cart, so it does not look like one,
  //    and it carries the way out.
  if (status === 'error') {
    return (
      <section className="container-narrow flex min-h-[60vh] items-center justify-center py-16">
        <div className="card flex w-full max-w-md flex-col items-center gap-3 px-8 py-14 text-center">
          <span className="bg-destructive/10 text-destructive flex h-16 w-16 items-center justify-center rounded-full">
            <IconBag size={32} />
          </span>
          <h1 className="text-2xl sm:text-3xl">{t('loadErrorTitle')}</h1>
          <p role="alert" className="text-muted-foreground">
            {t('loadErrorBody')}
          </p>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void retry()}
            className="btn-primary btn-md mt-3"
          >
            {tc('tryAgain')}
          </button>
        </div>
      </section>
    );
  }

  // 3. The server said the cart has no lines. Designed, never a bare sentence
  //    in blank space.
  if (status === 'empty' || !cart) {
    return (
      <section className="container-narrow flex min-h-[60vh] items-center justify-center py-16">
        <div className="card flex w-full max-w-md flex-col items-center gap-3 px-8 py-14 text-center">
          <span className="bg-secondary text-primary flex h-16 w-16 items-center justify-center rounded-full">
            <IconBag size={32} />
          </span>
          <h1 className="text-2xl sm:text-3xl">{t('emptyTitle')}</h1>
          <p className="text-muted-foreground">{t('emptySubtitle')}</p>
          <Link href="/products" className="btn-primary btn-md mt-3">
            {tc('continueShopping')}
            <IconArrowEnd size={18} className="rtl-flip" />
          </Link>
        </div>
      </section>
    );
  }

  // 4. Ready. (`cart.items` can be empty here for a moment: the last line was
  //    removed optimistically and the server has not confirmed it yet. The cart
  //    stays on screen until it does, and the checkout button below is closed.)
  // `canProceedToCheckout` is closed while the cart is not ready, while a change
  // is still on its way to the server, while the reservation is expired and while
  // a TICKED line is unavailable. The line under the button says which.
  const canCheckoutNow = canProceedToCheckout && cart.items.length > 0;
  const hardReason = selectedItems.some((item) => item.isAvailable === false)
    ? t('unavailableItemsHint')
    : reservationExpired
      ? tr('expiredHint')
      : cart.items.length === 0
        ? t('emptyTitle')
        : selectedItems.length === 0
          ? t('selectItemsHint')
          : null;
  // Muted "waiting" while a click is holding for the cart's last writes, or the
  // button is closed only because a change is still pending; a hard reason (red)
  // otherwise.
  const checkoutNote = proceedingToCheckout
    ? { text: t('checkoutWaiting'), blocked: false }
    : canCheckoutNow
      ? null
      : hardReason
        ? { text: hardReason, blocked: true }
        : totalsStale
          ? { text: t('checkoutWaiting'), blocked: false }
          : null;

  // "Proceed to checkout" is a real link, so a modified click (new tab) and
  // right-click still work. A plain click waits until the cart writes the
  // shopper just made have reached the server, THEN navigates (`proceedToCheckout`
  // does both): checkout reads the cart from the server, and a tap on + a moment
  // ago must be in it. A failed write stays on the cart, rolled back, with the
  // alert above.
  function handleCheckoutClick(event: React.MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    void proceedToCheckout();
  }

  const renderCheckoutAction = (className: string) =>
    canCheckoutNow ? (
      /* `checkoutHref` carries `?items=` only for a strict subset; a full cart
         links to a bare /checkout exactly as before. */
      <Link
        href={checkoutHref}
        onClick={handleCheckoutClick}
        aria-busy={proceedingToCheckout || undefined}
        aria-describedby="cart-checkout-status"
        className={cn('btn-primary btn-lg', className)}
      >
        {proceedingToCheckout ? (
          <Ring className="border-primary-foreground/30 border-t-primary-foreground" />
        ) : null}
        {t('proceedToCheckout')}
        <IconArrowEnd size={20} className="rtl-flip" />
      </Link>
    ) : (
      <button
        type="button"
        disabled
        aria-disabled="true"
        aria-describedby="cart-checkout-status"
        className={cn('btn-primary btn-lg opacity-50', className)}
      >
        {t('proceedToCheckout')}
        <IconArrowEnd size={20} className="rtl-flip" />
      </button>
    );

  return (
    <section className="container-narrow py-8 lg:py-12">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h1 className="text-3xl sm:text-4xl">
          {t('title')}{' '}
          <span className="text-muted-foreground font-sans text-base font-normal">
            ({itemCount} {itemCount === 1 ? tc('item') : tc('items')})
          </span>
        </h1>
      </div>
      {/* Subtle, and never blocking: the cart stays fully usable while this
          shows. Always mounted so a screen reader hears it appear. The row keeps
          its height whether or not it shows anything: an indicator that adds a
          line when it appears pushes the quantity buttons down mid-tap, and the
          next tap of a quick burst lands above the button. */}
      <div className="min-h-5">
        <span
          role="status"
          className="text-muted-foreground inline-flex items-center gap-2 font-sans text-xs"
        >
          {isSyncing ? (
            <>
              <Ring className="h-3.5 w-3.5" />
              {t('syncing')}
            </>
          ) : null}
        </span>
      </div>

      {/* A cart write that failed and was rolled back. Dismissible; it also
          clears itself on the next successful write. */}
      {mutationError && (
        <div
          role="alert"
          className="bg-destructive/10 text-destructive border-destructive/20 mt-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm font-medium"
        >
          <p className="flex-1">{t(mutationErrorKey(mutationError))}</p>
          <button
            type="button"
            onClick={dismissMutationError}
            aria-label={t('dismissError')}
            className="hover:bg-destructive/10 -m-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors"
          >
            <IconX size={16} />
          </button>
        </div>
      )}

      {/* Reservation countdown. onExpire refreshes the cart and closes the
          checkout gate below. Passing it is what makes expiry mean anything. */}
      {cart.reservation?.hasReservation && (
        <ReservationCountdown
          reservation={cart.reservation}
          onExpire={onReservationExpired}
          className="mt-4"
        />
      )}

      <div className="mt-6 grid grid-cols-1 items-start gap-8 lg:grid-cols-3 lg:gap-10">
        {/* Cart Items */}
        <div className="lg:col-span-2">
          {/* Nudges */}
          {cart.nudges && cart.nudges.length > 0 && (
            <CartNudges nudges={cart.nudges} className="mb-4" />
          )}

          {/* Select-all. Partial checkout: only the ticked lines are sent to
              createCheckout, and whatever stays unticked is still in the cart
              (and still for sale) after payment. */}
          <div className="mb-3 flex items-center gap-3 px-1">
            <input
              id="cart-select-all"
              type="checkbox"
              checked={allSelected}
              onChange={(event) => setAllSelected(event.target.checked)}
              className="accent-primary h-4 w-4 cursor-pointer"
            />
            <label htmlFor="cart-select-all" className="text-foreground cursor-pointer text-sm">
              {tc('all')}
            </label>
          </div>

          {/* Cart items */}
          <ul className="card divide-y overflow-hidden">
            {cart.items.map((item) => (
              <li key={item.id} className="flex items-start gap-3 p-4 sm:p-5">
                <input
                  type="checkbox"
                  checked={selectedItemIds.includes(item.id)}
                  onChange={() => toggleItemSelected(item.id)}
                  aria-label={item.product.name}
                  className="accent-primary mt-8 h-4 w-4 shrink-0 cursor-pointer"
                />
                <div className="min-w-0 flex-1">
                  <CartItem item={item} />
                  {upgrades?.upgrades?.[item.productId] && (
                    <CartUpgradeBanner
                      suggestion={upgrades.upgrades[item.productId]}
                      cartItem={item}
                      className="mt-4"
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>

          {/* Bundle offers */}
          {bundles?.bundles && bundles.bundles.length > 0 && (
            <section className="mt-6">
              <h3 className="mb-3 text-xl">{t('bundleOffers')}</h3>
              <div className="space-y-4">
                {bundles.bundles.map((offer) => (
                  <CartBundleOfferCard
                    key={offer.id}
                    offer={offer}
                    cartId={cart.id}
                    onAdd={refreshCart}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Coupon input */}
          <div className="mt-6">
            <p className="text-foreground mb-2 text-sm font-semibold">{t('couponTitle')}</p>
            <CouponInput cart={cart} />
          </div>
        </div>

        {/* Summary sidebar */}
        <aside className="lg:sticky lg:top-24">
          <div className="card space-y-5 p-5 sm:p-6">
            {/* Totals are the last CONFIRMED ones from the server (this page
                never computes prices). While a change is still on its way they
                are dimmed, not hidden. */}
            <div
              aria-busy={totalsStale}
              className={cn('space-y-5 transition-opacity', totalsStale && 'opacity-60')}
            >
              <FreeShippingBar />
              {/* Totals are for the WHOLE cart. A partial selection is priced
                  authoritatively on the checkout page, which is the only place
                  the server has scoped the discounts and tax to the subset. */}
              <CartSummary />
              {totalsStale && <span className="sr-only">{t('totalsUpdating')}</span>}
            </div>

            {/* Shown once the shopper unticks anything. At zero selected this
                is what explains the disabled button below — a count, so it
                needs no copy of its own. */}
            {!allSelected && (
              <p className="text-muted-foreground text-center text-xs">
                {selectedItems.length} {selectedItems.length === 1 ? tc('item') : tc('items')}
              </p>
            )}

            {/* Proceed to checkout. When the gate is closed this must be a
                real disabled control, never a styled-down link: an anchor
                ignores `disabled` and would still navigate. The reason sits
                beside it, and the same line says "waiting" while the click is
                holding for the cart's last writes. */}
            <div ref={summaryCtaRef}>
              {renderCheckoutAction('w-full')}
              <p
                id="cart-checkout-status"
                role="status"
                className={cn(
                  'mt-2 text-center text-xs',
                  checkoutNote?.blocked ? 'text-destructive' : 'text-muted-foreground'
                )}
              >
                {checkoutNote?.text ?? null}
              </p>
            </div>

            <p className="text-muted-foreground flex items-center justify-center gap-1.5 text-xs">
              <IconShield size={16} />
              {t('secureCheckoutNote')}
            </p>
          </div>

          <p className="mt-4 text-center">
            <Link
              href="/products"
              className="text-primary text-sm font-medium underline-offset-2 hover:underline"
            >
              {tc('continueShopping')}
            </Link>
          </p>
        </aside>
      </div>

      {/* Manual recommendations (the merchant's own list) */}
      {cartRecs?.recommendations && cartRecs.recommendations.length > 0 && (
        <CartRecommendationSection
          title={t('youMightAlsoNeed')}
          items={cartRecs.recommendations}
          className="mt-12"
        />
      )}

      {/* Automatic suggestions from purchase history: ONE group, its own rail AFTER the manual one,
          never merged into it. Never contains a product already in the cart. */}
      {cartRecs?.automaticRecommendations &&
        cartRecs.automaticRecommendations.items.length > 0 &&
        (cartRecs.automaticRecommendations.kind !== 'bought_together' ||
          storeInfo?.upsell?.frequentlyBoughtTogetherEnabled) && (
          <CartRecommendationSection
            title={
              cartRecs.automaticRecommendations.kind === 'bought_together'
                ? tp('frequentlyBoughtTogether')
                : tp('productsYouMayLike')
            }
            items={cartRecs.automaticRecommendations.items}
            className="mt-12"
          />
        )}

      {/* Phone checkout bar. In normal flow at the END of the page, so it can
          never sit on top of the footer; `sticky` keeps it at the bottom of the
          screen while the items scroll. It stands down (still taking up its
          space, so nothing jumps) while the in-page button is on screen. The
          bottom padding keeps it clear of the home indicator. */}
      <div
        role="region"
        aria-label={t('checkoutBarLabel')}
        className={cn(
          'bg-background/95 sticky bottom-0 z-30 -mx-4 mt-8 border-t px-4 pt-3 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden',
          summaryCtaInView && 'invisible'
        )}
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-center gap-4">
          <div
            aria-busy={totalsStale}
            className={cn('min-w-0 flex-1 transition-opacity', totalsStale && 'opacity-60')}
          >
            <p className="text-muted-foreground text-xs">{tc('total')}</p>
            <p className="text-foreground truncate text-lg font-bold">
              {formatPrice(totals.total, { currency }) as string}
            </p>
          </div>
          {renderCheckoutAction('shrink-0')}
        </div>
      </div>
    </section>
  );
}
