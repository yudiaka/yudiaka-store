'use client';

/**
 * Mini-cart drawer — a slide-over sheet anchored to the header cart side
 * (logical `end`, so it hugs the cart icon in both RTL and LTR).
 *
 * Opens via `openCartDrawer()` (fired after a successful add-to-cart);
 * the header cart icon itself still navigates to /cart — the drawer never
 * hijacks that. Closes on overlay click, Escape, the X, or any CTA.
 *
 * Stays mounted so the slide transition runs both ways; when closed it is
 * `inert` + aria-hidden so nothing inside is focusable.
 */
import { useEffect, useRef, useState } from 'react';
import { Link, useRouter } from '@/core/lib/navigation';
import { formatPrice } from 'brainerce';
import { useCart } from '@/core/providers/store-provider';
import { useTranslations } from '@/core/lib/translations';
import { useCurrency } from '@/core/lib/use-currency';
import { getErrorCode } from '@/core/lib/add-to-cart-error';
import { CartItem } from '@/ui/cart/cart-item';
import { FreeShippingBar } from '@/ui/cart/free-shipping-bar';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/core/lib/utils';
import { IconBag, IconX } from '@/ui/shared/icons';

const OPEN_EVENT = 'cart-drawer:open';

/** Ask the mounted drawer to slide open (no-op during SSR). */
export function openCartDrawer() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OPEN_EVENT));
  }
}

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

export function CartDrawer() {
  const [open, setOpen] = useState(false);
  const {
    cart,
    itemCount,
    totals,
    status,
    hintCount,
    isSyncing,
    totalsStale,
    mutationError,
    dismissMutationError,
    flush,
    retry,
  } = useCart();
  const t = useTranslations('cart');
  const tc = useTranslations('common');
  const currency = useCurrency();
  const router = useRouter();
  const closeRef = useRef<HTMLButtonElement>(null);
  // True from the click on "Proceed to checkout" until the queued cart writes
  // have landed (and we have navigated, or decided not to).
  const [waitingForCart, setWaitingForCart] = useState(false);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  // Open state side-effects: Escape to close, scroll lock, focus the X.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const close = () => setOpen(false);
  const items = cart?.items ?? [];

  // A real link (so a new tab still works), but a plain click first waits until
  // the cart writes the shopper just made have reached the server: checkout
  // reads the cart from the server, and a tap on + a moment ago must be in it.
  async function handleCheckoutClick(event: React.MouseEvent<HTMLAnchorElement>) {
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
    if (waitingForCart) return;
    setWaitingForCart(true);
    try {
      const { ok } = await flush();
      // A failed write is already on screen (the alert in the list) and rolled
      // back: stay open so the shopper sees what the server actually holds.
      if (ok) {
        close();
        router.push('/checkout');
      }
    } finally {
      setWaitingForCart(false);
    }
  }

  return (
    <div
      aria-hidden={!open}
      inert={!open}
      className={cn('fixed inset-0 z-50', !open && 'pointer-events-none')}
    >
      {/* Overlay */}
      <div
        onClick={close}
        aria-hidden="true"
        className={cn(
          'bg-foreground/35 absolute inset-0 backdrop-blur-[2px] transition-opacity duration-300 motion-reduce:transition-none',
          open ? 'opacity-100' : 'opacity-0'
        )}
      />

      {/* Panel — anchored at the logical end (same side as the cart icon) */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t('title')}
        className={cn(
          'bg-background absolute inset-y-0 end-0 flex w-full max-w-md flex-col shadow-2xl transition-transform duration-300 ease-out motion-reduce:transition-none sm:rounded-s-3xl sm:border-s',
          open ? 'translate-x-0' : 'ltr:translate-x-full rtl:-translate-x-full'
        )}
      >
        <header className="flex items-center gap-3 border-b px-5 py-4">
          <h2 className="font-display text-foreground text-xl font-semibold">{t('title')}</h2>
          {itemCount > 0 && (
            <span className="bg-primary text-primary-foreground flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold">
              {itemCount}
            </span>
          )}
          {/* Subtle, never blocking. Always mounted so a screen reader hears it appear. */}
          <span role="status" className="text-muted-foreground text-xs">
            {isSyncing ? t('syncing') : null}
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={close}
            aria-label={tc('close')}
            className="text-foreground hover:bg-secondary ms-auto flex h-10 w-10 items-center justify-center rounded-full transition-colors"
          >
            <IconX size={20} />
          </button>
        </header>

        {status === 'loading' ? (
          // No answer yet: rows the size of the cart we remember, never the empty state.
          <div
            role="status"
            aria-busy="true"
            aria-label={t('loadingLabel')}
            className="flex-1 overflow-y-auto px-5 py-4"
          >
            <ul className="divide-y" aria-hidden="true">
              {Array.from({ length: hintCount > 0 ? Math.min(hintCount, 4) : 2 }, (_, index) => (
                <li key={index} className="flex items-start gap-4 py-4 first:pt-0">
                  <Skeleton className="bg-secondary h-20 w-20 shrink-0 rounded-lg motion-reduce:animate-none" />
                  <div className="flex-1 space-y-2.5">
                    <Skeleton className="bg-secondary h-4 w-2/3 motion-reduce:animate-none" />
                    <Skeleton className="bg-secondary h-3 w-1/3 motion-reduce:animate-none" />
                    <Skeleton className="bg-secondary h-9 w-28 rounded-full motion-reduce:animate-none" />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : status === 'error' ? (
          // The load FAILED: not an empty cart, so not shown like one.
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="bg-destructive/10 text-destructive flex h-16 w-16 items-center justify-center rounded-full">
              <IconBag size={24} />
            </span>
            <p className="font-display text-foreground text-lg font-semibold">
              {t('loadErrorTitle')}
            </p>
            <p role="alert" className="text-muted-foreground max-w-xs text-sm">
              {t('loadErrorBody')}
            </p>
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void retry()}
              className="btn-primary btn-sm mt-2"
            >
              {tc('tryAgain')}
            </button>
          </div>
        ) : status === 'empty' || !cart ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="bg-secondary text-muted-foreground flex h-16 w-16 items-center justify-center rounded-full">
              <IconBag size={24} />
            </span>
            <p className="font-display text-foreground text-lg font-semibold">{t('emptyTitle')}</p>
            <p className="text-muted-foreground max-w-xs text-sm">{t('emptySubtitle')}</p>
            <Link href="/products" onClick={close} className="btn-primary btn-sm mt-2">
              {tc('continueShopping')}
            </Link>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {/* A cart write that failed and was rolled back. Dismissible; it
                  also clears itself on the next successful write. */}
              {mutationError && (
                <div
                  role="alert"
                  className="bg-destructive/10 text-destructive border-destructive/20 mb-4 flex items-start gap-3 rounded-xl border px-3 py-2.5 text-sm font-medium"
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
              <FreeShippingBar className="mb-4" />
              <ul className="divide-y">
                {items.map((item) => (
                  <li key={item.id} className="py-4 first:pt-0">
                    <CartItem item={item} />
                  </li>
                ))}
              </ul>
            </div>

            <footer className="bg-secondary/40 border-t px-5 py-4">
              {/* Totals are the last CONFIRMED ones from the server. While a
                  change is still on its way they are dimmed, not hidden. */}
              <div
                aria-busy={totalsStale}
                className={cn('transition-opacity', totalsStale && 'opacity-60')}
              >
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{tc('subtotal')}</span>
                  <strong className="text-foreground text-base">
                    {formatPrice(totals.subtotal, { currency }) as string}
                  </strong>
                </div>
                {totals.discount > 0 && (
                  <div className="text-primary mt-1 flex items-center justify-between text-sm">
                    <span>{tc('discount')}</span>
                    <span>-{formatPrice(totals.discount, { currency }) as string}</span>
                  </div>
                )}
                {totalsStale && <span className="sr-only">{t('totalsUpdating')}</span>}
              </div>
              <p className="text-muted-foreground mt-1 text-xs">{t('shippingAtCheckout')}</p>
              <div className="mt-4 grid gap-2">
                {/* Same gate as the cart page: a line the server marked
                    unavailable blocks checkout, and so does an empty list. A
                    disabled-looking anchor would still navigate, so use a real
                    disabled button. */}
                {items.length === 0 || items.some((item) => item.isAvailable === false) ? (
                  <>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      aria-describedby="cart-drawer-checkout-status"
                      className="btn-primary btn-lg w-full opacity-50"
                    >
                      {t('proceedToCheckout')}
                    </button>
                    <p
                      id="cart-drawer-checkout-status"
                      role="status"
                      className="text-destructive text-center text-xs"
                    >
                      {items.length === 0 ? t('emptyTitle') : t('unavailableItemsHint')}
                    </p>
                  </>
                ) : (
                  <>
                    <Link
                      href="/checkout"
                      onClick={handleCheckoutClick}
                      aria-busy={waitingForCart || undefined}
                      aria-describedby="cart-drawer-checkout-status"
                      className="btn-primary btn-lg w-full"
                    >
                      {t('proceedToCheckout')}
                    </Link>
                    <p
                      id="cart-drawer-checkout-status"
                      role="status"
                      className="text-muted-foreground text-center text-xs"
                    >
                      {waitingForCart ? t('checkoutWaiting') : null}
                    </p>
                  </>
                )}
                <Link href="/cart" onClick={close} className="btn-outline btn-lg w-full">
                  {t('viewCart')}
                </Link>
              </div>
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}
