'use client';

import { Suspense, useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/core/lib/navigation';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import { Link } from '@/core/lib/navigation';
import type {
  Checkout,
  ShippingRate,
  SetShippingAddressDto,
  ShippingDestinations,
  PickupLocation,
  CheckoutBumpsResponse,
  CheckoutCustomFieldDefinition,
} from 'brainerce';
import { formatPrice } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import {
  useStoreInfo,
  useCart,
  useAuth,
  useRegion,
  useStoreCapabilities,
} from '@/core/providers/store-provider';
import { useCurrency } from '@/core/lib/use-currency';
import { CheckoutForm } from '@/components/checkout/checkout-form';
import { ShippingStep } from '@/components/checkout/shipping-step';
import { PickupPointStep } from '@/components/checkout/pickup-point-step';
import { PaymentStep } from '@/components/checkout/payment-step';
import { DeliveryMethodStep } from '@/components/checkout/delivery-method-step';
import { PickupStep } from '@/components/checkout/pickup-step';
import { CustomFieldsStep } from '@/components/checkout/custom-fields-step';
import { TaxDisplay } from '@/components/checkout/tax-display';
import { OrderBumpCard } from '@/components/checkout/order-bump-card';
import { OrderCustomizations } from '@/components/account/order-customizations';
import { CouponInput } from '@/ui/cart/coupon-input';
import { GiftCardInput } from '@/ui/cart/gift-card-input';
import { LoyaltyCreditInput } from '@/ui/cart/loyalty-credit-input';
import { ReservationCountdown } from '@/ui/cart/reservation-countdown';
import { LoadingSpinner } from '@/ui/shared/loading-spinner';
import { useTranslations } from '@/core/lib/translations';
import {
  addToCartErrorMessageKey,
  toAddToCartError,
  type AddToCartError,
} from '@/core/lib/add-to-cart-error';
import { cn } from '@/core/lib/utils';
import { linePresentmentUnitPrice } from '@/core/lib/display-price';
import { isValidCheckoutId } from '@/core/lib/safe-redirect';
import { confirmCheckoutCompleted, isUncertainCompleteFailure } from '@/core/lib/complete-recovery';
import { trackBeginCheckout } from '@/core/lib/tracking';
import {
  judgeAgreement,
  judgeTaken,
  parsePriceDrift,
  parsePricesChanged,
  takeAgreedPrices,
  type PriceDriftLine,
} from '@/core/lib/price-drift';

// Remembers which checkout belongs to which cart for this browser tab, so a
// shopper who leaves /checkout and comes back (the bare link has no
// `?checkout_id=`) resumes the same checkout instead of re-entering everything.
const CHECKOUT_RESUME_PREFIX = 'brainerce:checkout:';

function readStoredCheckoutId(cartId: string): string | null {
  try {
    const raw = window.sessionStorage.getItem(CHECKOUT_RESUME_PREFIX + cartId);
    return isValidCheckoutId(raw) ? raw : null;
  } catch {
    return null;
  }
}

function storeCheckoutId(cartId: string, checkoutId: string): void {
  try {
    window.sessionStorage.setItem(CHECKOUT_RESUME_PREFIX + cartId, checkoutId);
  } catch {
    // Private mode / blocked storage: resuming is a convenience, never required.
  }
}

function clearStoredCheckoutId(cartId: string): void {
  try {
    window.sessionStorage.removeItem(CHECKOUT_RESUME_PREFIX + cartId);
  } catch {
    // ignore
  }
}

// A checkout the shopper can still continue. COMPLETED, FAILED and EXPIRED are over.
// The two payment statuses stay in: a shopper who backs out of (or fails) the provider's
// page returns to `/checkout?checkout_id=...` with the checkout in exactly that state.
const RESUMABLE_STATUSES: ReadonlySet<string> = new Set([
  'PENDING',
  'SHIPPING_SET',
  'PAYMENT_PENDING',
  'PAYMENT_PROCESSING',
]);

type LineKeyed = { productId: string; variantId?: string | null; quantity: number };
const lineKey = (i: LineKeyed) => `${i.productId}:${i.variantId ?? ''}:${i.quantity}`;

/**
 * ⛔ EVERY checkout the page did not create a moment ago passes through this before it is
 * shown: the one remembered in sessionStorage AND the one named by `?checkout_id=`. A link
 * carries no proof it still fits. The browser autocompletes old checkout links into the
 * address bar, so a shopper with a brand-new cart lands on a checkout from yesterday: old
 * lines, an old shipping rate, sometimes an old currency. The payment step then answers 409
 * (`currency_not_enabled`) and the page reads "Payment Not Configured".
 *
 * Reused only while ALL hold:
 *  - it is still open (see RESUMABLE_STATUSES);
 *  - it has not expired (`expiresAt`);
 *  - it is in the currency the store charges now (a store that switched currency leaves
 *    every older checkout unpayable);
 *  - every one of its lines (product, variant, quantity) is in the cart now.
 *
 * `allowPartial` decides what "in the cart" means. A checkout opened from the cart page with
 * `?items=` covers only some lines, so a link may name a SUBSET of the cart. A checkout
 * remembered in sessionStorage is always a whole-cart one and must match it exactly: a line
 * added since would otherwise be left out of what the shopper pays for.
 */
function isResumableCheckout(
  prior: Checkout,
  cart: { items: LineKeyed[] },
  currency: string | undefined,
  allowPartial: boolean
): boolean {
  if (!RESUMABLE_STATUSES.has(prior.status)) return false;
  if (prior.expiresAt) {
    const expires = Date.parse(prior.expiresAt);
    if (Number.isFinite(expires) && expires <= Date.now()) return false;
  }
  // Unknown current currency (store info not loaded, empty guest cart): do not guess.
  if (currency && prior.currency && prior.currency !== currency) return false;
  if (prior.lineItems.length === 0) return false;

  const checkoutLines = prior.lineItems.map(lineKey);
  const cartLines = cart.items.map(lineKey);
  if (!allowPartial) {
    const a = [...checkoutLines].sort();
    const b = [...cartLines].sort();
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  const inCart = new Set(cartLines);
  return checkoutLines.every((line) => inCart.has(line));
}

/** True when the checkout's lines are exactly the cart's lines (not a `?items=` subset). */
function coversWholeCart(prior: Checkout, cart: { items: LineKeyed[] }): boolean {
  return isResumableCheckout(prior, cart, undefined, false);
}

type CheckoutStep =
  | 'method'
  | 'address'
  | 'shipping'
  | 'pickup-point'
  | 'pickup'
  | 'custom-fields'
  | 'payment';

function CheckoutContent() {
  const searchParams = useSearchParams();
  const { storeInfo } = useStoreInfo();
  const { capabilities } = useStoreCapabilities();
  // `status`, not `cart === null`: an empty guest cart has no id and `loading`
  // has no cart yet, and the page must tell "still loading", "could not load"
  // and "nothing in the cart" apart. `refreshCart` is kept ONLY for changes the
  // cart store did not make itself (see the three call sites below).
  const { cart, status, refreshCart, retry, flush, store } = useCart();
  const { isLoggedIn } = useAuth();
  // The shopper's "save my card" consent from the details step (unchecked by default).
  const [saveCardConsent, setSaveCardConsent] = useState(false);
  // Offer that consent only when the store's payment provider can actually
  // save a card here — a box that saves nothing misleads the shopper.
  const [savedCardsAvailable, setSavedCardsAvailable] = useState(false);
  useEffect(() => {
    if (!isLoggedIn) return;
    let cancelled = false;
    getClient()
      .getPaymentProviders()
      .then((res) => {
        // Read loosely: older published SDKs do not type this field yet.
        const provider = res.defaultProvider as { supportsSavedCards?: boolean } | undefined;
        if (!cancelled) setSavedCardsAvailable(provider?.supportsSavedCards === true);
      })
      .catch(() => {
        // No providers info → no offer; checkout itself is unaffected.
      });
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn]);
  // ⛔ THE call the region feature exists for. Product reads alone and the
  // shopper is SHOWN one price and CHARGED another: the checkout records the
  // region for reporting and for scoping which payment providers are offered.
  // `undefined` on a store with no regions, and the field is then omitted.
  const { regionId } = useRegion();
  const currency = useCurrency();
  const router = useRouter();
  const t = useTranslations('checkout');
  const tc = useTranslations('common');
  const tr = useTranslations('reservation');
  const tp = useTranslations('productDetail');

  const [step, setStep] = useState<CheckoutStep>('address');
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [shippingRates, setShippingRates] = useState<ShippingRate[]>([]);
  const [selectedRateId, setSelectedRateId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [destinations, setDestinations] = useState<ShippingDestinations | null>(null);
  const [pickupLocations, setPickupLocations] = useState<PickupLocation[]>([]);
  const [deliveryType, setDeliveryType] = useState<'shipping' | 'pickup'>('shipping');
  const [isAllDigital, setIsAllDigital] = useState(false);
  const [prefillAddress, setPrefillAddress] = useState<SetShippingAddressDto | null>(null);
  const [prefillCustomer, setPrefillCustomer] = useState<{
    email: string;
    firstName?: string;
    lastName?: string;
    phone?: string;
  } | null>(null);
  const [hasSavedAddress, setHasSavedAddress] = useState(false);
  const [orderBumps, setOrderBumps] = useState<CheckoutBumpsResponse | null>(null);
  const [addedBumpIds, setAddedBumpIds] = useState<Set<string>>(new Set());
  const [bumpLoading, setBumpLoading] = useState<string | null>(null);
  const [bumpError, setBumpError] = useState<AddToCartError | null>(null);
  const [customFields, setCustomFields] = useState<CheckoutCustomFieldDefinition[]>([]);
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, unknown>>({});
  const [customFieldsLoading, setCustomFieldsLoading] = useState(false);

  // ---- A price moved since an item was added ----
  //
  // `createCheckout` refuses a cart in which a line costs something else now (400 PRICE_DRIFT).
  // Charging the new price unseen is the risk the refusal exists for, so the shopper is shown which
  // lines moved (old and new price) and chooses: accept the new prices (the cart takes them, the
  // checkout is created again) or go back to the cart. `initNonce` re-runs the init effect below.
  const [priceDrift, setPriceDrift] = useState<PriceDriftLine[] | null>(null);
  const [acceptingPrices, setAcceptingPrices] = useState(false);
  const [priceDriftFailed, setPriceDriftFailed] = useState(false);
  // The price moved AGAIN after the shopper was shown it: shown again, and asked again.
  const [priceDriftChangedAgain, setPriceDriftChangedAgain] = useState(false);
  const [initNonce, setInitNonce] = useState(0);

  // ---- Reservation expiry blocks payment ----
  //
  // When the reservation window runs out the held stock goes back on sale, so
  // the amount and the line items on this page may no longer be deliverable.
  // Payment is blocked until the shopper revisits the cart. Both pieces of
  // state key on the reservation's `expiresAt` rather than a bare boolean, so
  // the block survives a remount of the countdown and the ref stops the cart
  // refresh from looping. This page does not refetch the checkout, so the
  // block stands for the rest of the session once it closes.
  const reservationExpiresAt = checkout?.reservation?.expiresAt ?? null;
  const handledExpiryRef = useRef<string | null>(null);
  const [expiredWindow, setExpiredWindow] = useState<string | null>(null);
  const reservationExpired = expiredWindow !== null && expiredWindow === reservationExpiresAt;

  const handleReservationExpired = useCallback(() => {
    if (!reservationExpiresAt) return;
    setExpiredWindow(reservationExpiresAt);
    if (handledExpiryRef.current === reservationExpiresAt) return;
    handledExpiryRef.current = reservationExpiresAt;
    // Keep the header badge honest: the server may have dropped lines that
    // are no longer purchasable. A real refresh is right here: the server
    // changed the cart on its own clock, not through a store action.
    void refreshCart();
  }, [reservationExpiresAt, refreshCart]);

  // ---- Payment step follows the cart ----
  //
  // A payment intent is minted for the total at the moment the payment step
  // mounts. An order bump, a coupon or a gift card changes the cart (and the
  // total) after that, so the mounted `PaymentStep` would let the shopper pay an
  // intent for the OLD total while the cart holds different lines; the server now
  // refuses such an order and the payment has to be refunded. So every such change
  // (1) unmounts the payment step the moment it starts, (2) re-reads the checkout,
  // which makes the server re-quote the total from the cart lines, and (3) mounts a
  // NEW `PaymentStep` (new `key`) that asks for a fresh intent for that total.
  // Until all of that is done there is no pay button on the page.
  const [pendingCartSyncs, setPendingCartSyncs] = useState(0);
  const [paymentKey, setPaymentKey] = useState(0);
  const [paymentSyncFailed, setPaymentSyncFailed] = useState(false);
  // The total the shopper explicitly accepted after a CHECKOUT_TOTAL_CHANGED. The next payment step
  // is started WITH it, so if the total moved again meanwhile the platform answers a new 409 and the
  // shopper confirms that figure too. Cleared by every other reload (a cart change shows the buyer
  // the new total on the page itself).
  const [confirmedTotal, setConfirmedTotal] = useState<number | null>(null);
  // Only the newest reload may write the checkout: two quick changes (a bump,
  // then a coupon) must not let the older answer overwrite the newer one.
  const checkoutSyncSeqRef = useRef(0);

  const beginPaymentSync = useCallback(() => setPendingCartSyncs((n) => n + 1), []);
  const endPaymentSync = useCallback(() => setPendingCartSyncs((n) => Math.max(0, n - 1)), []);

  // Re-read the checkout so the totals shown (and the next intent) are the
  // re-quoted ones, then force a fresh `PaymentStep`. Never throws: a failed
  // read leaves `paymentSyncFailed` set, and the payment step stays unmounted
  // behind a retry rather than offering a stale intent.
  const reloadCheckoutForPayment = useCallback(async (checkoutId: string, accepted?: number) => {
    const seq = ++checkoutSyncSeqRef.current;
    try {
      const updated = await getClient().getCheckout(checkoutId);
      if (seq !== checkoutSyncSeqRef.current) return;
      setCheckout(updated);
      setPaymentSyncFailed(false);
      setConfirmedTotal(
        typeof accepted === 'number' && Number.isFinite(accepted) ? accepted : null
      );
      setPaymentKey((k) => k + 1);
    } catch (err) {
      console.error('Failed to reload checkout after a cart change:', err);
      if (seq === checkoutSyncSeqRef.current) setPaymentSyncFailed(true);
    }
  }, []);

  // `begin_checkout` — fired once the cart is loaded, guarded by a ref so a
  // re-render (or the shopper returning from a canceled payment) doesn't
  // report a second checkout start for the same cart.
  const beganCheckoutForCartRef = useRef<string | null>(null);
  useEffect(() => {
    if (!cart?.id || !cart.items?.length) return;
    if (beganCheckoutForCartRef.current === cart.id) return;
    beganCheckoutForCartRef.current = cart.id;
    trackBeginCheckout(cart, currency);
  }, [cart, currency]);

  /**
   * Whether gift cards already cover the whole order.
   *
   * Read from `providerAmountDue`, which the SERVER computes — never from a
   * subtraction done here. The total is deliberately unchanged by a gift card,
   * so any figure derived in the browser would have to re-implement the tender
   * arithmetic and could disagree with what the backend will actually charge.
   */
  const isFullyCovered =
    !!checkout && parseFloat(checkout.providerAmountDue ?? checkout.total) <= 0;

  const handlePlaceFreeOrder = async () => {
    if (!checkout || placing) return;
    try {
      setPlacing(true);
      setPlaceError(null);
      await getClient().completeCheckout(checkout.id);
      // `checkout_id`, NOT the order id. The confirmation page reads
      // `checkout_id` and every other caller (payment-step, all three of its
      // redirect paths) sends that. Sending the order id instead meant the page
      // found no parameter it recognised, made zero requests, and rendered its
      // "missing payment information" state over an order that had just been
      // placed and paid for — with the cart still full.
      //
      // The order id `completeCheckout` returns is deliberately not used: the
      // page resolves the order from the checkout, which is also what makes a
      // reload of the confirmation URL work.
      router.push(`/order-confirmation?checkout_id=${encodeURIComponent(checkout.id)}`);
    } catch (err) {
      // A 502/503/504 or a dropped connection does not say whether the order was created (the
      // server may have finished and emptied the cart). Ask the checkout before showing a failure,
      // so the shopper is never told "could not place" about an order that exists.
      if (isUncertainCompleteFailure(err)) {
        const completed = await confirmCheckoutCompleted(() =>
          getClient().getCheckout(checkout.id)
        );
        if (completed) {
          router.push(`/order-confirmation?checkout_id=${encodeURIComponent(checkout.id)}`);
          return;
        }
        // Never the raw "Request failed with status 502". Trying again is safe: completing a
        // checkout is idempotent on the server.
        setPlaceError(t('placeFailed'));
        setPlacing(false);
        return;
      }
      // The cart changed after this checkout was quoted (a line edited in another tab): no order
      // was created. Re-read the checkout so the total shown is the current one, then the buyer
      // can place the order again.
      const refusal = err as { statusCode?: number; details?: { code?: string } } | null;
      if (refusal?.statusCode === 400 && refusal.details?.code === 'CHECKOUT_CART_CHANGED') {
        void reloadCheckoutForPayment(checkout.id);
      }
      // Said out loud. A silent failure here leaves someone staring at a button
      // that did nothing, holding a card they believe they have already spent.
      setPlaceError(err instanceof Error ? err.message : t('placeFailed'));
      setPlacing(false);
    }
  };

  // Check for returning from canceled payment
  const canceled = searchParams.get('canceled') === 'true';
  const checkoutIdParam = searchParams.get('checkout_id');
  const existingCheckoutId = isValidCheckoutId(checkoutIdParam) ? checkoutIdParam : null;

  // ---- Partial checkout ----
  //
  // The cart page hands the ticked lines over as `?items=id1,id2` and omits
  // the param entirely for a full cart. Read as a raw string here and resolved
  // against the live cart inside initCheckout: it is URL input, so it is only
  // ever used after filtering against ids the cart actually has, and it is
  // read once at init rather than added to the effect's deps — a change must
  // not silently create a SECOND checkout for the same cart.
  const selectedItemsParam = searchParams.get('items');

  // Pre-fill address and customer data from profile when logged in
  useEffect(() => {
    if (!isLoggedIn) return;
    getClient()
      .getCheckoutPrefillData()
      .then((data) => {
        if (data.customer) setPrefillCustomer(data.customer);
        if (data.shippingAddress) {
          setPrefillAddress(data.shippingAddress);
          setHasSavedAddress(true);
        }
      })
      .catch(() => {});
  }, [isLoggedIn]);

  // Initialize or resume checkout (only once)
  const checkoutInitRef = useRef(false);
  const cartIdRef = useRef<string | null>(null);

  useEffect(() => {
    // Only init once, or if cart ID actually changed (e.g. cart was replaced)
    if (!cart?.id) return;
    if (checkoutInitRef.current && cartIdRef.current === cart.id) return;
    checkoutInitRef.current = true;
    cartIdRef.current = cart.id;

    const initCheckout = async () => {
      try {
        setInitializing(true);
        setError(null);
        const client = getClient();

        // A checkout is created from what the SERVER holds. If a quantity tap or
        // an add is still on its way (the shopper clicked through from the cart a
        // moment after editing it), wait for it, or the checkout charges for
        // lines they no longer see. Then work from the cart as it is NOW: the
        // `cart` this effect closed over may predate the change.
        const flushed = await flush();
        if (!flushed.ok) {
          setError(t('failedToInitCheckout'));
          return;
        }
        const liveCart = store.getSnapshot().cart ?? cart;

        // Fetch shipping destinations and pickup locations in parallel
        client
          .getShippingDestinations()
          .then(setDestinations)
          .catch(() => {});

        const locations = await client.getPickupLocations().catch(() => [] as PickupLocation[]);
        setPickupLocations(locations);

        // The bare /checkout link carries no id. Look for the one this tab already
        // opened for this very cart, and use it only while it still matches the
        // cart. A shopper choosing a subset of lines always starts a fresh one.
        //
        // ⛔ The id in the address bar gets the SAME vetting (`isResumableCheckout`): a link is
        // not proof the checkout still fits this cart, this currency, this moment. One that
        // fails is dropped and a fresh checkout is created below, exactly as when the link
        // carries no id at all. Currency: what the store charges NOW, else the cart's (a checkout
        // is created in its cart's currency). Never the `'USD'` fallback of `useCurrency()`,
        // which a page still loading store info would trip over.
        const currentCurrency = storeInfo?.currency ?? liveCart.currency;
        let resumed: Checkout | null = null;
        if (existingCheckoutId) {
          try {
            const prior = await client.getCheckout(existingCheckoutId);
            // A link may name a partial (`?items=`) checkout, so a subset of the cart is fine.
            if (isResumableCheckout(prior, liveCart, currentCurrency, true)) resumed = prior;
          } catch {
            // 404 / not this shopper's: same as a stale one.
          }
          if (!resumed) clearStoredCheckoutId(liveCart.id);
        } else if (!selectedItemsParam) {
          const storedId = readStoredCheckoutId(liveCart.id);
          if (storedId) {
            try {
              const prior = await client.getCheckout(storedId);
              if (isResumableCheckout(prior, liveCart, currentCurrency, false)) resumed = prior;
              else clearStoredCheckoutId(liveCart.id);
            } catch {
              clearStoredCheckoutId(liveCart.id);
            }
          }
        }

        // Resume what passed the check above
        if (resumed) {
          const existing = resumed;
          // Remember it for a bare `/checkout` link only when it is the WHOLE cart's checkout.
          if (coversWholeCart(existing, liveCart)) storeCheckoutId(liveCart.id, existing.id);
          setCheckout(existing);

          // Preload custom field definitions and any existing values so the
          // step indicator and "change options" affordance work on resume.
          client
            .getCheckoutCustomFields(existing.id)
            .then((fields) => {
              setCustomFields(fields);
              const existingValues = (
                existing as unknown as {
                  customFieldValues?: Record<string, unknown> | null;
                }
              ).customFieldValues;
              if (existingValues) setCustomFieldValues(existingValues);
            })
            .catch(() => {
              setCustomFields([]);
            });

          // Determine step based on checkout state
          const allDigital = existing.lineItems.every(
            (i) => (i.product as unknown as { isDownloadable?: boolean }).isDownloadable
          );
          setIsAllDigital(allDigital);
          if (allDigital) {
            // Digital products: show contact info step if email not set, else payment
            setStep(existing.email ? 'payment' : 'address');
          } else if (existing.deliveryType === 'pickup' && existing.pickupLocation) {
            setDeliveryType('pickup');
            setStep('payment');
          } else if (
            existing.shippingAddress &&
            existing.shippingRateId &&
            existing.shippingMethod?.requiresPickupPoint &&
            !existing.pickupPoint
          ) {
            // A rate that delivers to a pickup point is chosen, the point is not: payment would be refused.
            setStep('pickup-point');
          } else if (existing.shippingAddress && existing.shippingRateId) {
            setStep('payment');
          } else if (existing.shippingAddress) {
            // Fetch shipping rates
            const rates = await client.getShippingRates(existing.id);
            setShippingRates(rates);
            setStep('shipping');
          } else if (locations.length > 0) {
            setStep('method');
          }
          return;
        }

        // Create new checkout — cart is always server-side now.
        //
        // `selectedItemIds` scopes the checkout to a subset of the cart: after
        // payment those lines are removed and the rest stay in the still-ACTIVE
        // cart. Sent ONLY when the shopper picked a strict, non-empty subset —
        // an empty result (a stale link, or ids from another cart) and a
        // full-cart selection both fall through to the normal whole-cart call,
        // because omitting the field is what "check out everything" means.
        const cartItemIds = new Set(liveCart.items.map((item) => item.id));
        const requestedItemIds = (selectedItemsParam ?? '')
          .split(',')
          .map((id) => id.trim())
          .filter((id) => cartItemIds.has(id));
        const isStrictSubset =
          requestedItemIds.length > 0 && requestedItemIds.length < cartItemIds.size;

        const newCheckout = await client.createCheckout({
          cartId: liveCart.id,
          ...(isStrictSubset ? { selectedItemIds: requestedItemIds } : {}),
          ...(regionId ? { regionId } : {}),
        });
        setCheckout(newCheckout);
        // A subset checkout belongs to those lines only, never to the whole cart.
        if (!isStrictSubset) storeCheckoutId(liveCart.id, newCheckout.id);

        // Put the id in the URL so a RELOAD resumes instead of starting over.
        //
        // The resume path above already reads `?checkout_id=`, but until now only
        // a payment provider's return URL ever set it. A shopper who refreshed
        // lost their address, their shipping choice, and — visibly — any gift
        // card they had applied, because a fresh checkout cannot see holds that
        // belong to the abandoned one. The money was never lost, but it looked
        // lost, and re-entering the same code was correctly refused because the
        // old hold still reserved it.
        //
        // `replaceState`, not router.replace: this is the same page and the same
        // checkout, so it must not push history, re-render, or move the scroll
        // position out from under someone mid-form.
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          url.searchParams.set('checkout_id', newCheckout.id);
          window.history.replaceState(window.history.state, '', url);
        }

        // If all items are downloadable, skip shipping — show contact info step
        const allDigital = newCheckout.lineItems.every(
          (i) => (i.product as unknown as { isDownloadable?: boolean }).isDownloadable
        );
        setIsAllDigital(allDigital);
        if (allDigital) {
          setStep('address');
          return;
        }

        // If pickup locations exist, start with delivery method selection
        if (locations.length > 0) {
          setStep('method');
        }
      } catch (err) {
        // A price moved since an item was added: not a failure, a question for the shopper.
        const drift = parsePriceDrift(err);
        if (drift) {
          setPriceDrift(drift);
          return;
        }
        // A store that is at its plan's order cap, or suspended, refuses to open a
        // checkout at all (402 PLAN_ORDERS_EXHAUSTED / STORE_SUSPENDED). Their
        // `message` is written for the merchant ("must upgrade their plan"), so the
        // shopper gets a plain sentence instead. `details.code` is the response
        // body's machine code (the same value as `BrainerceError.code`).
        const body = (err as { details?: { code?: unknown } } | null)?.details;
        const code = typeof body?.code === 'string' ? body.code : undefined;
        if (code === 'PLAN_ORDERS_EXHAUSTED' || code === 'STORE_SUSPENDED') {
          setError(t('storeNotAcceptingOrders'));
        } else {
          setError(err instanceof Error ? err.message : t('failedToInitCheckout'));
        }
      } finally {
        setInitializing(false);
      }
    };

    initCheckout();
    // `regionId` is a dependency because a checkout is created ONCE per cart:
    // if the shopper switches region on the cart page and lands here, the
    // effect has to re-run or the checkout is stamped with the region they
    // just left.
  }, [cart?.id, existingCheckoutId, regionId, initNonce]);

  // The shopper accepted the new prices THEY WERE SHOWN: the server takes them into the cart's
  // lines, the cart store re-reads, and the init effect creates the checkout again. What they
  // agreed to is a CEILING per line (a price no higher than the one shown; see `judgeAgreement`),
  // and the shop can move a price again between the moment it was shown and the moment it is
  // taken, so: the cart is judged before taking, the prices are sent to the server (which refuses
  // with 409 PRICES_CHANGED and changes nothing if one is above them), and the cart is judged
  // again after (a server that predates the rule ignores what was sent). Whenever a price breaks
  // the agreement, EVERY changed line is shown again and the shopper is asked again, never taken
  // on a consent that was for another number. A failure leaves everything as it was and says so.
  const acceptNewPrices = async () => {
    if (!cart?.id || acceptingPrices || !priceDrift) return;
    setAcceptingPrices(true);
    setPriceDriftFailed(false);
    try {
      const client = getClient();
      const live = await client.getCart(cart.id);
      const liveItems = live.items ?? [];
      const verdict = judgeAgreement(priceDrift, liveItems);
      if (verdict.breaks) {
        setPriceDrift(verdict.lines);
        // A refusal whose lines could not be read had nothing shown yet: this IS the first list.
        setPriceDriftChangedAgain(priceDrift.length > 0);
        return;
      }
      // Nothing moved (the prices went back, and none is above what was agreed): nothing to take,
      // so the server is not called at all.
      if (liveItems.some((item) => item.priceChanged)) {
        let taken;
        try {
          taken = await takeAgreedPrices(client, cart.id, priceDrift);
        } catch (err) {
          const refused = parsePricesChanged(err);
          if (refused && refused.length > 0) {
            // The server saw a price above what was agreed and changed nothing: show its lines.
            setPriceDrift(refused);
            setPriceDriftChangedAgain(true);
            return;
          }
          throw err;
        }
        await refreshCart();
        const afterTake = judgeTaken(liveItems, taken.items ?? [], priceDrift);
        if (afterTake.breaks) {
          // What was agreed and what was taken differ: say so, and the next click agrees to the
          // price now held (the check before taking then finds nothing left to take).
          setPriceDrift(afterTake.lines);
          setPriceDriftChangedAgain(true);
          return;
        }
      }
      setPriceDrift(null);
      setPriceDriftChangedAgain(false);
      checkoutInitRef.current = false;
      setInitNonce((n) => n + 1);
    } catch {
      setPriceDriftFailed(true);
    } finally {
      setAcceptingPrices(false);
    }
  };

  // Load order bumps when checkout is available
  useEffect(() => {
    if (!checkout?.id || storeInfo?.upsell?.checkoutOrderBumpEnabled === false) {
      setOrderBumps(null);
      return;
    }
    const client = getClient();
    client
      .getCheckoutBumps(checkout.id)
      .then((data) => {
        setOrderBumps(data);
        // Detect already-added bumps from cart
        if (cart?.items) {
          const existingBumpIds = new Set<string>();
          for (const item of cart.items) {
            const meta = item.metadata as Record<string, unknown> | undefined;
            if (meta?.isOrderBump && meta?.orderBumpId) {
              existingBumpIds.add(meta.orderBumpId as string);
            }
          }
          setAddedBumpIds(existingBumpIds);
        }
      })
      .catch(() => {});
  }, [checkout?.id, storeInfo?.upsell?.checkoutOrderBumpEnabled]);

  // Handle bump toggle
  async function handleBumpToggle(bumpId: string, add: boolean, variantId?: string) {
    if (!cart?.id || bumpLoading) return;
    setBumpError(null);
    // The payment step comes off the page BEFORE the cart changes, so there is
    // no moment where the old intent can still be paid against the new lines.
    beginPaymentSync();
    try {
      setBumpLoading(bumpId);
      const client = getClient();
      if (add) {
        await client.addOrderBump(cart.id, bumpId, variantId);
        setAddedBumpIds((prev) => new Set([...prev, bumpId]));
      } else {
        await client.removeOrderBump(cart.id, bumpId);
        setAddedBumpIds((prev) => {
          const next = new Set(prev);
          next.delete(bumpId);
          return next;
        });
      }
      // A refresh is right here: an order bump is added or
      // removed with its own SDK call, which the cart store does not know about,
      // so its view has to be told to re-read.
      await refreshCart();
    } catch (err) {
      // A bump is an extra cart line, so it can be refused by the 50-line cap
      // like any other add. Logging alone left the checkbox springing back with
      // no explanation, at the least forgiving point in the flow.
      setBumpError(toAddToCartError(err));
      console.error('Failed to toggle order bump:', err);
    } finally {
      // Re-quote the checkout and remount the payment step even when the toggle
      // failed: after a refused add the cart is unchanged and the server hands
      // back the same open intent, and after a half-applied one this is what
      // keeps a stale intent off the page.
      if (checkout?.id) await reloadCheckoutForPayment(checkout.id);
      endPaymentSync();
      setBumpLoading(null);
    }
  }

  // Handle shipping address submission
  async function handleAddressSubmit(
    address: SetShippingAddressDto,
    consent: { acceptsMarketing: boolean; saveDetails: boolean; saveCard: boolean }
  ) {
    if (!checkout) return;
    // Held for the payment step: the card is vaulted only when the shopper
    // ticked the consent box on THIS checkout (lost on reload → not saved).
    setSaveCardConsent(consent.saveCard);

    try {
      setLoading(true);
      setError(null);
      const client = getClient();

      if (isAllDigital) {
        // Digital products: set customer info only, skip shipping
        const updated = await client.setCheckoutCustomer(checkout.id, {
          email: address.email,
          firstName: address.firstName,
          lastName: address.lastName,
          phone: address.phone,
          acceptsMarketing: consent.acceptsMarketing,
          notes: address.notes,
        });
        setCheckout(updated);
        setStep('payment');
      } else {
        const response = await client.setShippingAddress(checkout.id, address);
        setCheckout(response.checkout);
        setShippingRates(response.rates);
        setStep('shipping');
      }

      // Update marketing preference for logged-in users
      if (isLoggedIn) {
        try {
          await client.updateMyProfile({ acceptsMarketing: consent.acceptsMarketing });
        } catch {
          // non-critical
        }
      }

      // Save address to profile if checkbox was checked and no existing saved address
      if (isLoggedIn && consent.saveDetails && !hasSavedAddress && !isAllDigital) {
        try {
          await client.addMyAddress({
            firstName: address.firstName,
            lastName: address.lastName,
            line1: address.line1,
            line2: address.line2,
            city: address.city,
            region: address.region,
            postalCode: address.postalCode,
            country: address.country,
            phone: address.phone,
            isDefault: true,
          });
        } catch {
          // non-critical
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('failedToSaveAddress');
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  // After shipping/pickup is set, decide whether to show the custom-fields step
  // or jump straight to payment. Returns the next step.
  async function loadCustomFieldsOrSkip(checkoutId: string): Promise<CheckoutStep> {
    try {
      const fields = await getClient().getCheckoutCustomFields(checkoutId);
      setCustomFields(fields);
      return fields.length > 0 ? 'custom-fields' : 'payment';
    } catch {
      // If the endpoint isn't available or fails, fall through to payment
      // rather than blocking the customer.
      setCustomFields([]);
      return 'payment';
    }
  }

  // Handle shipping method selection
  async function handleShippingSelect(rateId: string) {
    if (!checkout) return;

    try {
      setLoading(true);
      setError(null);
      setSelectedRateId(rateId);
      const client = getClient();

      const updated = await client.selectShippingMethod(checkout.id, rateId);
      setCheckout(updated);
      // A rate that delivers to a carrier pickup point needs the shopper to choose the point first.
      if (shippingRates.find((rate) => rate.id === rateId)?.requiresPickupPoint) {
        setStep('pickup-point');
        return;
      }
      setStep(await loadCustomFieldsOrSkip(updated.id));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('failedToSelectShipping');
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  // The shopper chose a carrier pickup point: the server returned the checkout with it stored.
  async function handlePickupPointChosen(updated: Checkout) {
    try {
      setLoading(true);
      setError(null);
      setCheckout(updated);
      setStep(await loadCustomFieldsOrSkip(updated.id));
    } finally {
      setLoading(false);
    }
  }

  // Submit custom fields
  async function handleCustomFieldsApply() {
    if (!checkout) return;
    try {
      setCustomFieldsLoading(true);
      setError(null);
      const updated = await getClient().setCheckoutCustomFields(checkout.id, customFieldValues);
      setCheckout(updated);
      setStep('payment');
    } catch (err) {
      const message = err instanceof Error ? err.message : t('customFieldsFailed');
      setError(message);
    } finally {
      setCustomFieldsLoading(false);
    }
  }

  // Handle delivery method selection
  async function handleDeliveryTypeSelect(method: 'shipping' | 'pickup') {
    if (!checkout) return;

    try {
      setLoading(true);
      setError(null);
      setDeliveryType(method);
      const client = getClient();

      await client.setDeliveryType(checkout.id, method);

      if (method === 'shipping') {
        setStep('address');
      } else {
        setStep('pickup');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : t('failedToSetDeliveryMethod');
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  // Handle pickup location selection
  async function handlePickupSelect(
    locationId: string,
    customerInfo: { email: string; firstName?: string; lastName?: string; phone?: string }
  ) {
    if (!checkout) return;

    try {
      setLoading(true);
      setError(null);
      const client = getClient();

      const updated = await client.selectPickupLocation(checkout.id, {
        pickupRateId: locationId,
        email: customerInfo.email,
        firstName: customerInfo.firstName,
        lastName: customerInfo.lastName,
        phone: customerInfo.phone,
      });
      setCheckout(updated);
      setStep(await loadCustomFieldsOrSkip(updated.id));
    } catch (err) {
      const message = err instanceof Error ? err.message : t('failedToSelectPickup');
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  // Re-read the cart and the checkout after a coupon apply/remove.
  // Here (and only here) a refresh is right: on this page the coupon goes through
  // applyCheckoutCoupon/removeCheckoutCoupon, which change the cart without the
  // cart store knowing. The checkout
  // totals are updated server-side, so the checkout is re-fetched too, to get the
  // updated discountAmount and total.
  //
  // The same handler serves the gift-card field. A coupon or a gift card moves the
  // total the open payment intent was minted for, so the payment step is unmounted
  // while this runs and remounted (fresh intent) once the checkout is re-read.
  const handleCouponUpdate = useCallback(async () => {
    beginPaymentSync();
    try {
      await refreshCart();
    } catch (err) {
      console.error('Failed to refresh cart after coupon update:', err);
    }
    try {
      if (checkout) await reloadCheckoutForPayment(checkout.id);
    } finally {
      endPaymentSync();
    }
  }, [checkout, refreshCart, beginPaymentSync, endPaymentSync, reloadCheckoutForPayment]);

  // Branch on the cart store's `status`. Reading `cart === null` here conflated
  // three different things: a spinner that never ends for an empty guest cart
  // (it has no id, so the checkout never initialises and `initializing` never
  // clears), a blank "empty cart" flash while the cart was still loading, and
  // an "empty cart" lie when the cart simply failed to load.
  if (status === 'loading' || (initializing && status === 'ready')) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <h1 className="text-foreground text-2xl font-bold">{t('errorTitle')}</h1>
        <p className="text-destructive mt-2">{t('failedToInitCheckout')}</p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => void retry()}
            className="bg-primary text-primary-foreground inline-flex items-center rounded px-6 py-3 font-medium transition-opacity hover:opacity-90"
          >
            {tc('tryAgain')}
          </button>
          <Link
            href="/cart"
            className="border-border text-foreground hover:bg-muted inline-flex items-center rounded border px-6 py-3 font-medium transition-colors"
          >
            {t('returnToCart')}
          </Link>
        </div>
      </div>
    );
  }

  // Empty cart
  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <h1 className="text-foreground text-2xl font-bold">{t('emptyCart')}</h1>
        <p className="text-muted-foreground mt-2">{t('emptyCartSubtitle')}</p>
        <Link
          href="/products"
          className="bg-primary text-primary-foreground mt-6 inline-flex items-center rounded px-6 py-3 font-medium transition-opacity hover:opacity-90"
        >
          {tc('shopNow')}
        </Link>
      </div>
    );
  }

  if (priceDrift && !checkout) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
        <h1 className="text-foreground text-center text-2xl font-bold">{t('priceDriftTitle')}</h1>
        <p className="text-muted-foreground mt-2 text-center">{t('priceDriftIntro')}</p>
        {priceDriftChangedAgain && (
          <p className="text-foreground mt-3 text-center font-medium" role="status">
            {t('priceDriftChangedAgain')}
          </p>
        )}
        {priceDrift.length > 0 && (
          <ul className="border-border mt-6 divide-y rounded border">
            {priceDrift.map((line) => {
              const item = cart?.items.find((i) => i.id === line.itemId);
              const name = item
                ? `${item.product.name}${item.variant?.name ? ` (${item.variant.name})` : ''}`
                : t('priceDriftUnknownItem');
              return (
                <li
                  key={line.itemId}
                  className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
                >
                  <span className="text-foreground min-w-0 flex-1 break-words">{name}</span>
                  <span className="text-muted-foreground shrink-0" dir="ltr">
                    <span className="line-through">
                      {formatPrice(parseFloat(line.from), { currency }) as string}
                    </span>{' '}
                    <span className="text-foreground font-semibold">
                      {formatPrice(parseFloat(line.to), { currency }) as string}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {priceDriftFailed && (
          <p className="text-destructive mt-4 text-center" role="alert">
            {t('priceDriftFailed')}
          </p>
        )}
        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => void acceptNewPrices()}
            disabled={acceptingPrices}
            className="bg-primary text-primary-foreground inline-flex items-center rounded px-6 py-3 font-medium transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {acceptingPrices ? t('priceDriftAccepting') : t('priceDriftAccept')}
          </button>
          <Link
            href="/cart"
            className="border-border text-foreground hover:bg-muted inline-flex items-center rounded border px-6 py-3 font-medium transition-colors"
          >
            {t('returnToCart')}
          </Link>
        </div>
      </div>
    );
  }

  if (error && !checkout) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 text-center sm:px-6 lg:px-8">
        <h1 className="text-foreground text-2xl font-bold">{t('errorTitle')}</h1>
        <p className="text-destructive mt-2">{error}</p>
        <Link
          href="/cart"
          className="bg-primary text-primary-foreground mt-6 inline-flex items-center rounded px-6 py-3 font-medium transition-opacity hover:opacity-90"
        >
          {t('returnToCart')}
        </Link>
      </div>
    );
  }

  const customFieldsStep =
    customFields.length > 0
      ? [{ key: 'custom-fields' as CheckoutStep, label: t('stepCustomFields') }]
      : [];

  const steps: { key: CheckoutStep; label: string }[] = isAllDigital
    ? [
        { key: 'address', label: t('stepContactInfo') },
        ...customFieldsStep,
        { key: 'payment', label: t('stepPayment') },
      ]
    : pickupLocations.length > 0
      ? deliveryType === 'pickup'
        ? [
            { key: 'method', label: t('stepMethod') },
            { key: 'pickup', label: t('stepPickup') },
            ...customFieldsStep,
            { key: 'payment', label: t('stepPayment') },
          ]
        : [
            { key: 'method', label: t('stepMethod') },
            { key: 'address', label: t('stepAddress') },
            { key: 'shipping', label: t('stepShipping') },
            ...customFieldsStep,
            { key: 'payment', label: t('stepPayment') },
          ]
      : [
          { key: 'address', label: t('stepAddress') },
          { key: 'shipping', label: t('stepShipping') },
          ...customFieldsStep,
          { key: 'payment', label: t('stepPayment') },
        ];

  const currentStepIndex = steps.findIndex((s) => s.key === step);

  // FX-at-checkout. When the region charges in its own currency the checkout carries `presentment` (the amounts
  // the buyer is CHARGED) and each line a `presentmentUnitPrice`. The whole summary is then shown in that one
  // currency, as the SDK docs instruct, so the shopper never reads dollars on the lines and euros only at the
  // bottom. It is used only when EVERY line has its presentment price and no gift card is applied (a card is held
  // in the store currency and leaves a different amount for the provider): otherwise the rows keep the store
  // currency and the "Amount charged" row below states the charged number.
  const presentment = checkout?.presentment ?? null;
  const showInPresentment =
    presentment !== null &&
    (checkout?.lineItems?.length ?? 0) > 0 &&
    (checkout?.lineItems ?? []).every((li) => linePresentmentUnitPrice(li) !== undefined) &&
    (checkout?.tenders?.length ?? 0) === 0;
  const summaryCurrency = showInPresentment && presentment ? presentment.currency : currency;
  /** The amount in the summary currency: the presentment figure when shown, else the store-currency one. */
  const inSummary = (storeAmount: string, presentmentAmount: string | undefined): number =>
    parseFloat(showInPresentment && presentmentAmount != null ? presentmentAmount : storeAmount);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-foreground mb-6 text-2xl font-bold">{t('title')}</h1>

      {/* Canceled payment banner */}
      {canceled && (
        <div className="mb-6 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800 dark:border-orange-800 dark:bg-orange-950/30 dark:text-orange-300">
          {t('paymentCanceledBanner')}
        </div>
      )}

      {/* Reservation countdown. onExpire is what blocks payment below. */}
      {checkout?.reservation?.hasReservation && (
        <ReservationCountdown
          reservation={checkout.reservation}
          onExpire={handleReservationExpired}
          className="mb-6"
        />
      )}

      {/* Expired reservation: payment is off the table until the cart is
          reviewed, so say so on every step, not only on the payment step. */}
      {reservationExpired && (
        <div className="bg-destructive/10 border-destructive/20 text-destructive mb-6 rounded-lg border px-4 py-3 text-sm">
          <p>{tr('expiredCheckout')}</p>
          <Link href="/cart" className="mt-2 inline-flex font-medium underline">
            {tr('backToCart')}
          </Link>
        </div>
      )}

      {/* Step indicator */}
      <div className="mb-8 flex items-center gap-2">
        {steps.map((s, index) => (
          <div key={s.key} className="flex items-center">
            {index > 0 && (
              <div
                className={cn(
                  'mx-2 h-px w-8 sm:w-12',
                  index <= currentStepIndex ? 'bg-primary' : 'bg-border'
                )}
              />
            )}
            <div className="flex items-center gap-2">
              <div
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium',
                  index < currentStepIndex
                    ? 'bg-primary text-primary-foreground'
                    : index === currentStepIndex
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                )}
              >
                {index < currentStepIndex ? (
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                ) : (
                  index + 1
                )}
              </div>
              <span
                className={cn(
                  'hidden text-sm sm:block',
                  index <= currentStepIndex
                    ? 'text-foreground font-medium'
                    : 'text-muted-foreground'
                )}
              >
                {s.label}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Error banner */}
      {error && checkout && (
        <div className="bg-destructive/10 border-destructive/20 text-destructive mb-6 rounded-lg border px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        {/* Main content */}
        <div className="lg:col-span-2">
          {/* Delivery Method */}
          {step === 'method' && (
            <div>
              <h2 className="text-foreground mb-4 text-lg font-semibold">{t('deliveryMethod')}</h2>
              <DeliveryMethodStep onSelect={handleDeliveryTypeSelect} />
            </div>
          )}

          {/* Address */}
          {step === 'address' && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-foreground text-lg font-semibold">
                  {isAllDigital ? t('contactInfo') : t('shippingAddress')}
                </h2>
                {!isAllDigital && pickupLocations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStep('method')}
                    className="text-primary text-sm hover:underline"
                  >
                    {t('changeMethod')}
                  </button>
                )}
              </div>
              <CheckoutForm
                onSubmit={handleAddressSubmit}
                loading={loading}
                destinations={isAllDigital ? null : destinations}
                showSaveDetails={isLoggedIn && !hasSavedAddress && !isAllDigital}
                showSaveCard={isLoggedIn && savedCardsAvailable}
                emailOnly={isAllDigital}
                initialValues={
                  checkout?.shippingAddress
                    ? {
                        email: checkout.email || '',
                        firstName: checkout.shippingAddress.firstName,
                        lastName: checkout.shippingAddress.lastName,
                        line1: checkout.shippingAddress.line1,
                        line2: checkout.shippingAddress.line2 || '',
                        city: checkout.shippingAddress.city,
                        region: checkout.shippingAddress.region || '',
                        postalCode: checkout.shippingAddress.postalCode,
                        country: checkout.shippingAddress.country,
                        phone: checkout.shippingAddress.phone || '',
                      }
                    : prefillAddress
                      ? {
                          email: prefillAddress.email,
                          firstName: prefillAddress.firstName,
                          lastName: prefillAddress.lastName,
                          line1: prefillAddress.line1,
                          line2: prefillAddress.line2 || '',
                          city: prefillAddress.city,
                          region: prefillAddress.region || '',
                          postalCode: prefillAddress.postalCode,
                          country: prefillAddress.country,
                          phone: prefillAddress.phone || '',
                        }
                      : prefillCustomer
                        ? {
                            email: prefillCustomer.email,
                            firstName: prefillCustomer.firstName || '',
                            lastName: prefillCustomer.lastName || '',
                            phone: prefillCustomer.phone || '',
                          }
                        : undefined
                }
              />
            </div>
          )}

          {/* Step 2: Shipping */}
          {step === 'shipping' && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-foreground text-lg font-semibold">{t('shippingMethod')}</h2>
                <button
                  type="button"
                  onClick={() => setStep('address')}
                  className="text-primary text-sm hover:underline"
                >
                  {t('editAddress')}
                </button>
              </div>

              <ShippingStep
                rates={shippingRates}
                selectedRateId={selectedRateId}
                onSelect={handleShippingSelect}
                loading={loading}
                currency={showInPresentment ? presentment?.currency : undefined}
                amountScale={
                  showInPresentment && presentment
                    ? parseFloat(presentment.fxChargingRate)
                    : undefined
                }
              />
            </div>
          )}

          {/* Carrier pickup point: where the parcel goes, for a rate that delivers to one */}
          {step === 'pickup-point' && checkout && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-foreground text-lg font-semibold">{t('pickupPointTitle')}</h2>
                <button
                  type="button"
                  onClick={() => setStep('shipping')}
                  className="text-primary text-sm hover:underline"
                >
                  {t('changeShippingMethod')}
                </button>
              </div>
              <PickupPointStep
                checkoutId={checkout.id}
                chosenId={checkout.pickupPoint?.id ?? null}
                onChosen={handlePickupPointChosen}
              />
            </div>
          )}

          {/* Pickup */}
          {step === 'pickup' && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-foreground text-lg font-semibold">{t('pickupLocation')}</h2>
                <button
                  type="button"
                  onClick={() => setStep('method')}
                  className="text-primary text-sm hover:underline"
                >
                  {t('changeMethod')}
                </button>
              </div>
              <PickupStep
                locations={pickupLocations}
                onSelect={handlePickupSelect}
                loading={loading}
                initialEmail={checkout?.email || ''}
              />
            </div>
          )}

          {/* Custom Fields (optional, between shipping/pickup and payment) */}
          {step === 'custom-fields' && checkout && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-foreground text-lg font-semibold">{t('customFieldsTitle')}</h2>
                <button
                  type="button"
                  onClick={() => setStep(deliveryType === 'pickup' ? 'pickup' : 'shipping')}
                  className="text-primary text-sm hover:underline"
                >
                  {deliveryType === 'pickup' ? t('changePickup') : t('changeShipping')}
                </button>
              </div>
              <CustomFieldsStep
                fields={customFields}
                values={customFieldValues}
                onChange={(key, value) =>
                  setCustomFieldValues((prev) => ({ ...prev, [key]: value }))
                }
                onApply={handleCustomFieldsApply}
                onUploadFile={(file) => getClient().uploadCustomizationFile(file)}
                timezone={storeInfo?.timezone}
                loading={customFieldsLoading}
              />
            </div>
          )}

          {/* Payment */}
          {step === 'payment' && checkout && (
            <div>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-foreground text-lg font-semibold">{t('payment')}</h2>
                {customFields.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setStep('custom-fields')}
                    className="text-primary text-sm hover:underline"
                  >
                    {t('changeOptions')}
                  </button>
                ) : (
                  !isAllDigital && (
                    <button
                      type="button"
                      onClick={() => setStep(deliveryType === 'pickup' ? 'pickup' : 'shipping')}
                      className="text-primary text-sm hover:underline"
                    >
                      {deliveryType === 'pickup' ? t('changePickup') : t('changeShipping')}
                    </button>
                  )
                )}
              </div>

              {/* Never mount the payment form on an expired reservation: the
                  stock behind these lines is back on sale, so a charge here
                  can take money for something that cannot ship. */}
              {reservationExpired ? (
                <div className="border-border rounded-lg border px-4 py-6 text-center">
                  <p className="text-foreground text-sm font-medium">{tr('expired')}</p>
                  <p className="text-muted-foreground mt-1 text-sm">{tr('expiredCheckout')}</p>
                  <Link
                    href="/cart"
                    className="bg-primary text-primary-foreground mt-4 inline-flex items-center rounded px-6 py-3 text-sm font-medium transition-opacity hover:opacity-90"
                  >
                    {tr('backToCart')}
                  </Link>
                </div>
              ) : isFullyCovered ? (
                /* Nothing left for a provider to charge.
                   Gift cards can cover an order completely, and demanding a
                   card for 0.00 is not a formality — most providers reject a
                   zero-amount charge outright, so the shopper is stuck holding
                   a paid-for order they cannot place. The backend already
                   derives this server-side (`isZeroDue`) and completes without
                   a payment, so the only thing missing was a way to ask. */
                <div className="border-border rounded-lg border px-4 py-6">
                  <p className="text-foreground text-sm font-medium">{t('fullyCovered')}</p>
                  <p className="text-muted-foreground mt-1 text-sm">{t('fullyCoveredHint')}</p>
                  {placeError && (
                    <p role="alert" className="text-destructive mt-3 text-sm">
                      {placeError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={handlePlaceFreeOrder}
                    disabled={placing || pendingCartSyncs > 0}
                    className="bg-primary text-primary-foreground mt-4 inline-flex items-center rounded px-6 py-3 text-sm font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {placing ? t('placing') : t('placeOrder')}
                  </button>
                </div>
              ) : pendingCartSyncs > 0 ? (
                /* The cart is changing (order bump, coupon, gift card), so the
                   intent the payment step minted is for a total that is about
                   to be wrong. No pay button until the checkout is re-quoted. */
                <div className="flex flex-col items-center justify-center py-12">
                  <LoadingSpinner size="lg" />
                  <p className="text-muted-foreground mt-4 text-sm">{t('preparingPayment')}</p>
                </div>
              ) : paymentSyncFailed ? (
                <div className="border-border rounded-lg border px-4 py-6 text-center">
                  <p role="alert" className="text-destructive text-sm">
                    {t('failedToStartCheckout')}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      beginPaymentSync();
                      void reloadCheckoutForPayment(checkout.id).finally(endPaymentSync);
                    }}
                    className="bg-primary text-primary-foreground mt-4 inline-flex items-center rounded px-6 py-3 text-sm font-medium transition-opacity hover:opacity-90"
                  >
                    {tc('tryAgain')}
                  </button>
                </div>
              ) : (
                // `key`: a new total needs a new intent. The step mints one when it
                // mounts, so a remount is how it is told the cart changed.
                <PaymentStep
                  key={paymentKey}
                  checkoutId={checkout.id}
                  saveCard={saveCardConsent}
                  // The total on screen. If tax moved before the charge the step says so and, once the
                  // shopper accepts, the checkout is re-read and a new step starts with the new total.
                  expectedTotal={confirmedTotal ?? parseFloat(checkout.total)}
                  onAcceptTotalChange={(accepted) =>
                    void reloadCheckoutForPayment(checkout.id, accepted)
                  }
                />
              )}
            </div>
          )}
        </div>

        {/* Order summary sidebar */}
        <div className="lg:col-span-1">
          <div className="bg-muted/50 border-border sticky top-24 rounded-lg border p-6">
            <h3 className="text-foreground mb-4 text-lg font-semibold">{t('orderSummary')}</h3>

            {/* Line items */}
            {checkout?.lineItems && checkout.lineItems.length > 0 ? (
              <div className="mb-4 space-y-3">
                {checkout.lineItems.map((item) => {
                  const imageUrl = item.product.images?.[0]?.url || null;
                  const name = item.variant?.name || item.product.name;
                  const lineTotal =
                    inSummary(item.unitPrice, linePresentmentUnitPrice(item)) * item.quantity;

                  return (
                    <div key={item.id} className="space-y-1">
                      <div className="flex gap-3">
                        <div className="bg-muted relative h-12 w-12 flex-shrink-0 overflow-hidden rounded">
                          {imageUrl ? (
                            <Image
                              src={imageUrl}
                              alt={name}
                              fill
                              sizes="48px"
                              className="object-cover"
                            />
                          ) : (
                            <div className="text-muted-foreground absolute inset-0 flex items-center justify-center">
                              <svg
                                className="h-5 w-5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={1.5}
                                  d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                                />
                              </svg>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-foreground truncate text-sm">{name}</p>
                          <p className="text-muted-foreground text-xs">
                            {tc('qty')} {item.quantity}
                          </p>
                        </div>

                        <span className="text-foreground flex-shrink-0 text-sm font-medium">
                          {formatPrice(lineTotal, { currency: summaryCurrency }) as string}
                        </span>
                      </div>

                      {/* The buyer's own input on this line — engraving text,
                          uploaded photo, picked colour — so it can be checked
                          before paying. `CheckoutLineItem.customizations` is
                          the SDK's resolved label/value/type map, absent on a
                          line with no customization, so a plain order renders
                          exactly as before. */}
                      {item.customizations && (
                        <OrderCustomizations customizations={item.customizations} />
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              // Fallback to cart items if checkout line items aren't loaded yet
              cart && (
                <div className="mb-4 space-y-2">
                  <p className="text-muted-foreground text-sm">
                    {cart.items.length} {cart.items.length === 1 ? tc('item') : tc('items')}
                  </p>
                </div>
              )
            )}

            {/* Order bumps */}
            {orderBumps?.bumps && orderBumps.bumps.length > 0 && (
              <div className="border-border space-y-2 border-t pt-4">
                <p className="text-foreground text-xs font-semibold uppercase tracking-wide">
                  {t('addToYourOrder')}
                </p>
                {orderBumps.bumps.map((bump) => (
                  <OrderBumpCard
                    key={bump.id}
                    bump={bump}
                    isAdded={addedBumpIds.has(bump.id)}
                    onToggle={handleBumpToggle}
                    loading={bumpLoading === bump.id}
                  />
                ))}

                {/*
                  Why the bump was refused. Without it the checkbox just springs
                  back and the shopper is left guessing at checkout.
                */}
                {bumpError && (
                  <p className="text-destructive text-xs" role="alert">
                    {tp(addToCartErrorMessageKey(bumpError))}
                  </p>
                )}
              </div>
            )}

            {/* Coupon input — show from shipping/pickup step onwards (or immediately if digital) */}
            {cart &&
              (isAllDigital || step === 'shipping' || step === 'pickup' || step === 'payment') && (
                <div className="border-border border-t pt-4">
                  <CouponInput
                    cart={cart}
                    checkoutId={checkout?.id}
                    onUpdate={handleCouponUpdate}
                  />
                  {/* Beside the coupon field, and deliberately NOT inside it. A
                      coupon reduces what the order is worth; a gift card pays
                      for an order still worth the same. They look adjacent
                      because a shopper reaches for them at the same moment, and
                      they behave differently because they are different things. */}
                  {/* Hidden while the store has gift cards off (`hasGiftCards`), so the
                      shopper is not offered a box that can never accept a code. A card
                      already applied keeps the field so it can still be removed. */}
                  {checkout?.id &&
                    (capabilities?.features.hasGiftCards === true ||
                      (checkout.tenders?.length ?? 0) > 0) && (
                      <GiftCardInput
                        className="mt-3"
                        checkoutId={checkout.id}
                        tenders={checkout.tenders ?? []}
                        // Mirrors the server's own guard. Once an intent exists
                        // the checkout takes no more tender changes, so the field
                        // must stop offering them.
                        locked={
                          checkout.status === 'PAYMENT_PENDING' ||
                          checkout.status === 'PAYMENT_PROCESSING'
                        }
                        formatAmount={(value) =>
                          formatPrice(parseFloat(value), { currency }) as string
                        }
                        onUpdate={handleCouponUpdate}
                      />
                    )}
                  {/* The club balance of a CASHBACK club. Unlike the gift card above it IS a
                      discount: the total and the tax drop, the way a coupon's do. Only a signed-in
                      shopper on a store that runs the club is offered it; the control hides itself
                      when there is nothing to spend. */}
                  {checkout?.id && isLoggedIn && capabilities?.features.hasCashbackClub === true && (
                    <LoyaltyCreditInput
                      className="mt-3"
                      checkoutId={checkout.id}
                      revision={`${checkout.discountAmount}|${checkout.totalAmount}`}
                      locked={
                        checkout.status === 'PAYMENT_PENDING' ||
                        checkout.status === 'PAYMENT_PROCESSING'
                      }
                      formatAmount={(value) => formatPrice(parseFloat(value), { currency }) as string}
                      onUpdate={handleCouponUpdate}
                    />
                  )}
                </div>
              )}

            {/* Totals */}
            {checkout &&
              (() => {
                // Every row in this column is GROSS, and the tax row below is
                // informational. That is how a VAT receipt reads, it is what
                // `TaxDisplay` already says on its own line ("VAT 18% included"),
                // and it is exactly what the order-history summary renders — one
                // convention across all three, so a shopper who compares the
                // checkout against the order they later open sees the same
                // arithmetic twice.
                //
                // This deliberately drops an earlier attempt to show a NET
                // subtotal for inclusive stores. Two things were wrong with it.
                // It read `taxBreakdown.subtotal`, which is the net of every
                // TAXED LINE — shipping included — and then added
                // `shippingAmount` below, counting shipping twice: a real
                // checkout printed 54.06 + 9.99 + 7.93 beside a 61.99 total.
                // And a net subtotal cannot coexist with a tax row labelled
                // "included": either the shopper adds the tax, contradicting the
                // label, or they do not, and the column falls short of the total
                // by the whole VAT. Subtracting the shipping net back out fixes
                // the arithmetic and leaves the contradiction, so the row that
                // has to go is the special case itself.
                //
                // Gross + gross = total, with the VAT stated beneath it:
                // 52.00 + 9.99 = 61.99, "VAT 18% included 7.93".
                const displayedSubtotal = inSummary(checkout.subtotal, presentment?.subtotal);
                const subtotalLabel = tc('subtotal');
                return (
                  <div className="border-border space-y-2 border-t pt-4 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">{subtotalLabel}</span>
                      <span className="text-foreground">
                        {formatPrice(displayedSubtotal, { currency: summaryCurrency }) as string}
                      </span>
                    </div>

                    {(() => {
                      const totalDiscount = inSummary(
                        checkout.discountAmount,
                        presentment?.discountAmount
                      );
                      const ruleAmt = parseFloat(checkout.ruleDiscountAmount || '0');
                      const couponAmt = totalDiscount - ruleAmt;
                      const rules = cart?.appliedDiscounts;
                      if (totalDiscount <= 0) return null;
                      // The per-rule and coupon amounts are stored in the store currency, so a summary in the
                      // charged currency shows the discount as one row it can state exactly.
                      if (showInPresentment) {
                        return (
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground">{tc('discount')}</span>
                            <span className="text-destructive">
                              -
                              {
                                formatPrice(totalDiscount, {
                                  currency: summaryCurrency,
                                }) as string
                              }
                            </span>
                          </div>
                        );
                      }
                      return (
                        <>
                          {rules && rules.length > 0
                            ? rules.map((rule) => (
                                <div
                                  key={rule.ruleId}
                                  className="flex items-center justify-between"
                                >
                                  <span className="text-muted-foreground">{rule.ruleName}</span>
                                  <span className="text-destructive">
                                    -
                                    {
                                      formatPrice(parseFloat(rule.discountAmount), {
                                        currency,
                                      }) as string
                                    }
                                  </span>
                                </div>
                              ))
                            : ruleAmt > 0 && (
                                <div className="flex items-center justify-between">
                                  <span className="text-muted-foreground">
                                    {tc('generalDiscount')}
                                  </span>
                                  <span className="text-destructive">
                                    -{formatPrice(ruleAmt, { currency }) as string}
                                  </span>
                                </div>
                              )}
                          {checkout.couponCode && couponAmt > 0 && (
                            <div className="flex items-center justify-between">
                              <span className="text-muted-foreground">
                                {tc('couponDiscount')} ({checkout.couponCode})
                              </span>
                              <span className="text-destructive">
                                -{formatPrice(couponAmt, { currency }) as string}
                              </span>
                            </div>
                          )}
                          {!checkout.couponCode &&
                            ruleAmt <= 0 &&
                            (!rules || rules.length === 0) && (
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">{tc('discount')}</span>
                                <span className="text-destructive">
                                  -{formatPrice(totalDiscount, { currency }) as string}
                                </span>
                              </div>
                            )}
                        </>
                      );
                    })()}

                    {(parseFloat(checkout.shippingAmount) > 0 ||
                      checkout.deliveryType === 'pickup') && (
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          {checkout.deliveryType === 'pickup' ? tc('pickup') : tc('shipping')}
                        </span>
                        <span className="text-foreground">
                          {parseFloat(checkout.shippingAmount) === 0
                            ? tc('free')
                            : (formatPrice(
                                inSummary(checkout.shippingAmount, presentment?.shippingAmount),
                                { currency: summaryCurrency }
                              ) as string)}
                        </span>
                      </div>
                    )}

                    <TaxDisplay
                      addressSet={!!checkout.shippingAddress}
                      taxAmount={showInPresentment ? presentment?.taxAmount : checkout.taxAmount}
                      taxBreakdown={checkout.taxBreakdown}
                      currency={showInPresentment ? presentment?.currency : undefined}
                      amountScale={
                        showInPresentment && presentment
                          ? parseFloat(presentment.fxChargingRate)
                          : undefined
                      }
                    />

                    {/* Custom field surcharges (one line per applied surcharge) */}
                    {showInPresentment &&
                      checkout.appliedSurcharges &&
                      checkout.appliedSurcharges.length > 0 &&
                      inSummary('0', presentment?.surchargeAmount) > 0 && (
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground">
                            {checkout.appliedSurcharges.map((s) => s.name).join(', ')}
                          </span>
                          <span className="text-foreground">
                            {
                              formatPrice(inSummary('0', presentment?.surchargeAmount), {
                                currency: summaryCurrency,
                              }) as string
                            }
                          </span>
                        </div>
                      )}
                    {!showInPresentment &&
                      checkout.appliedSurcharges &&
                      checkout.appliedSurcharges.length > 0 && (
                        <>
                          {checkout.appliedSurcharges.map((s) => (
                            <div key={s.key} className="flex items-center justify-between">
                              <span className="text-muted-foreground">{s.name}</span>
                              <span className="text-foreground">
                                {formatPrice(Number(s.amount), { currency }) as string}
                              </span>
                            </div>
                          ))}
                        </>
                      )}

                    <div className="border-border mt-2 border-t pt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-foreground font-semibold">{tc('total')}</span>
                        <span className="text-foreground text-base font-semibold">
                          {
                            formatPrice(inSummary(checkout.total, presentment?.total), {
                              currency: summaryCurrency,
                            }) as string
                          }
                        </span>
                      </div>
                      {showInPresentment && presentment && (
                        <p className="text-muted-foreground mt-1 text-xs">
                          {t('chargedInCurrency', { currency: presentment.currency })}
                        </p>
                      )}

                      {/* Gift cards sit BELOW the total, not among the discounts
                          above it. The total is what the order is worth and does
                          not move; what changes is only what the card leaves for
                          the payment provider to charge. Putting this in the
                          discount block would understate the taxable base to the
                          shopper and on the receipt. */}
                      {checkout.tenders && checkout.tenders.length > 0 && (
                        <>
                          {checkout.tenders.map((tender) => (
                            <div
                              key={tender.tenderId}
                              className="mt-2 flex items-center justify-between text-sm"
                            >
                              <span className="text-muted-foreground">{tc('giftCard')}</span>
                              <span className="text-primary">
                                -
                                {
                                  formatPrice(parseFloat(tender.amountApplied), {
                                    currency,
                                  }) as string
                                }
                              </span>
                            </div>
                          ))}
                          <div className="border-border mt-2 flex items-center justify-between border-t pt-2">
                            <span className="text-foreground font-semibold">{tc('amountDue')}</span>
                            <span className="text-foreground text-base font-semibold">
                              {
                                formatPrice(
                                  parseFloat(checkout.providerAmountDue ?? checkout.total),
                                  {
                                    currency,
                                  }
                                ) as string
                              }
                            </span>
                          </div>
                        </>
                      )}

                      {/* FX-at-checkout presentment overlay (see SDK
                          `Checkout.presentment` docs). Normally the rows above
                          are already in the charged currency (`showInPresentment`)
                          and this row stays out. It appears only when they could
                          not be converted (a line without its presentment price,
                          or a gift card in the store currency): then it is the
                          one number the payment provider actually charges. */}
                      {checkout.presentment && !showInPresentment && (
                        <div className="border-border mt-2 flex items-center justify-between border-t pt-2 text-sm">
                          <span className="text-muted-foreground">
                            {tc('amountCharged')} ({checkout.presentment.currency})
                          </span>
                          <span className="text-foreground font-semibold">
                            {
                              formatPrice(parseFloat(checkout.presentment.total), {
                                currency: checkout.presentment.currency,
                              }) as string
                            }
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[60vh] items-center justify-center">
          <LoadingSpinner size="lg" />
        </div>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}
