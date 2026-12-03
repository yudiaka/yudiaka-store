'use client';

import { useEffect, useRef, useState } from 'react';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import type { CartItem as CartItemType } from 'brainerce';
import { getCartItemImage, formatPrice } from 'brainerce';
import { useCart } from '@/core/providers/store-provider';
import { useTranslations } from '@/core/lib/translations';
import { useCurrency } from '@/core/lib/use-currency';
import { cn } from '@/core/lib/utils';
import { getErrorCode } from '@/core/lib/add-to-cart-error';
import { OrderCustomizations } from '@/components/account/order-customizations';
import { IconMinus, IconPlus, IconTrash } from '@/ui/shared/icons';
import { NoPhotoTile } from '@/ui/shared/no-photo-tile';

interface CartItemProps {
  item: CartItemType;
  className?: string;
}

/**
 * Which `cart.*` string each refusal shows. A map rather than a ternary chain:
 * four outcomes nest badly, and this keeps the copy next to the reason.
 */
const LINE_ERROR_KEYS = {
  NOT_ENOUGH_STOCK: 'notEnoughStock',
  ITEM_UNAVAILABLE: 'itemUnavailable',
  UPDATE_FAILED: 'quantityUpdateFailed',
  REMOVE_FAILED: 'removeFailed',
} as const;

/**
 * Single cart line: image, name, variant, unit price, quantity controls,
 * remove, line total; the `item` prop comes from useCartPage().cart.
 */
export function CartItem({ item, className }: CartItemProps) {
  const t = useTranslations('common');
  const td = useTranslations('productDetail');
  const tc = useTranslations('cart');
  const currency = useCurrency();
  // The store owns the cart. `setQuantity` / `remove` change the line on screen
  // at once and send the write in order behind any earlier ones, so a tap is
  // never dropped and there is nothing to disable while one is in flight.
  const { setQuantity, remove, dismissMutationError, totalsStale } = useCart();
  // Why the last quantity change or removal did not take. Both used to fail into
  // console.error alone: the row snapped back to the quantity it already had, or
  // stayed put after Remove, and nothing on screen said why.
  const [lineError, setLineError] = useState<keyof typeof LINE_ERROR_KEYS | null>(null);
  // A removed line is gone from the cart at once, so this row unmounts before the
  // server answers. If that removal then FAILS the row is rebuilt as a NEW
  // instance and this one can no longer show anything: the cart-level alert has
  // to carry it. Only a row that is still on screen claims its own failure.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const productName = item.product.name;
  const imageUrl = getCartItemImage(item);
  const variantName = item.variant?.name;
  const unitPrice = parseFloat(item.unitPrice);
  const lineTotal = unitPrice * item.quantity;

  // The server decides purchasability, per line. `isAvailable === false` means
  // this line blocks checkout until it is removed, whether the stock ran out
  // (a released reservation is the common cause) or the product/variant was
  // withdrawn from sale. `unavailableReason` separates the two for the label.
  const isUnavailable = item.isAvailable === false;
  const unavailableLabel = isUnavailable
    ? item.unavailableReason === 'OUT_OF_STOCK'
      ? td('outOfStock')
      : td('unavailable')
    : null;

  async function handleQuantityChange(newQuantity: number) {
    if (newQuantity < 1) return;

    setLineError(null);
    const result = await setQuantity(item.id, newQuantity);
    if (result.ok || !mounted.current) return;
    // Two of these refusals are PERMANENT, and "please try again" would send
    // the shopper round a loop that cannot succeed: INSUFFICIENT_STOCK (more
    // than the inventory left) and PRODUCT_UNAVAILABLE (the line cannot be
    // bought at all any more). Both get their own sentence; everything else
    // is a blip worth one more tap. The 50-line cart cap is NOT a cause here
    // at all, it only ever refuses a brand new line. Both codes are part of
    // the documented API error catalogue, not guesses. Keep the log: the
    // shopper gets the sentence, the developer still needs the detail.
    const code = getErrorCode(result.error);
    setLineError(
      code === 'INSUFFICIENT_STOCK'
        ? 'NOT_ENOUGH_STOCK'
        : code === 'PRODUCT_UNAVAILABLE'
          ? 'ITEM_UNAVAILABLE'
          : 'UPDATE_FAILED'
    );
    // This row says it; clear the shared slot so the cart-level alert does not
    // say it a second time.
    dismissMutationError();
    console.error('Failed to update quantity:', result.error);
  }

  async function handleRemove() {
    setLineError(null);
    const result = await remove(item.id);
    if (result.ok) return;
    console.error('Failed to remove item:', result.error);
    // Nothing is lost when a remove fails, so the line is still there and
    // still correct. Say so anyway: a Remove that visibly does nothing reads
    // as a broken button. (Usually this row is already gone and the cart-level
    // alert does the saying, see `mounted` above.)
    if (!mounted.current) return;
    setLineError('REMOVE_FAILED');
    dismissMutationError();
  }

  return (
    <div className={cn('flex items-start gap-4', className)}>
      {/* Image — `relative` + fixed box are layout-critical for next/image fill */}
      <div className="bg-secondary relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border sm:h-24 sm:w-24">
        {imageUrl ? (
          <Image src={imageUrl} alt={productName} fill sizes="96px" className="object-cover" />
        ) : (
          <NoPhotoTile name={productName} size="sm" />
        )}
      </div>

      {/* Details */}
      <div className="min-w-0 flex-1">
        <h3 className="text-foreground font-sans text-[15px] font-semibold leading-snug">
          {productName}
        </h3>

        {/* Availability badge. This line blocks checkout while it shows. */}
        {unavailableLabel && (
          <span className="bg-destructive/10 text-destructive mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium">
            {unavailableLabel}
          </span>
        )}

        {/* Variant name */}
        {variantName && <p className="text-muted-foreground mt-0.5 text-xs">{variantName}</p>}

        {/* What the buyer typed / uploaded / picked, keyed by the field's own
            `key` and carrying the merchant's label. The SDK resolves this on
            the cart line itself (`CartItem.customizations`, same shape as
            `OrderItem.customizations`) so no product fetch is needed for the
            labels. Present only when the line has at least one value set, and
            the component returns null on an empty map, so a plain product
            renders exactly as before. */}
        {item.customizations && <OrderCustomizations customizations={item.customizations} />}

        {/* Unit price */}
        <p className="text-muted-foreground mt-1 text-sm">
          {formatPrice(unitPrice, { currency }) as string}
        </p>

        {/* Quantity controls + remove. The number is the line's quantity in the
            store's view, which already includes every tap made so far. The
            steppers stay live: a tap during a pending write is merged by the
            store. */}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div
            className="flex h-9 items-center rounded-full border"
            role="group"
            aria-label={td('quantityLabel')}
          >
            <button
              type="button"
              onClick={() => handleQuantityChange(item.quantity - 1)}
              disabled={item.quantity <= 1}
              aria-label={td('decreaseQuantity')}
              className="hover:bg-secondary flex h-full w-9 items-center justify-center rounded-s-full transition-colors disabled:opacity-40"
            >
              <IconMinus size={16} />
            </button>
            <span aria-live="polite" className="min-w-7 text-center text-sm font-semibold">
              {item.quantity}
            </span>
            <button
              type="button"
              onClick={() => handleQuantityChange(item.quantity + 1)}
              disabled={isUnavailable}
              aria-label={td('increaseQuantity')}
              className="hover:bg-secondary flex h-full w-9 items-center justify-center rounded-e-full transition-colors disabled:opacity-40"
            >
              <IconPlus size={16} />
            </button>
          </div>

          <button
            type="button"
            onClick={handleRemove}
            className="text-muted-foreground hover:text-destructive inline-flex items-center gap-1.5 text-xs font-medium transition-colors"
          >
            <IconTrash size={16} />
            {t('remove')}
          </button>
        </div>

        {/*
          Why the quantity change or the removal did not take. Keep it inside
          this line's own column: it describes THIS row, and a shopper with ten
          rows on screen has to be able to tell which one refused.
        */}
        {lineError && (
          <p role="alert" className="text-destructive mt-2 text-xs font-medium">
            {tc(LINE_ERROR_KEYS[lineError])}
          </p>
        )}
      </div>

      {/* Line total. Unit price times the quantity on screen, so it moves with
          the stepper; dimmed until the server confirms the quantity. */}
      <span
        className={cn(
          'text-foreground text-base font-semibold transition-opacity',
          totalsStale && 'opacity-60'
        )}
      >
        {formatPrice(lineTotal, { currency }) as string}
      </span>
    </div>
  );
}
