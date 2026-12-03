'use client';

import type { InventoryInfo } from 'brainerce';
import { cn } from '@/core/lib/utils';
import { useTranslations } from '@/core/lib/translations';
import { useStoreCapabilities } from '@/core/providers/store-provider';
import { resolveLowStockThreshold } from '@/core/lib/capabilities';
import { kitInventory } from '@/core/lib/kit';

interface StockBadgeProps {
  inventory: InventoryInfo | null | undefined;
  /**
   * KIT stock — pass `product.kitAvailable` whenever the product may be a kit.
   *
   * ⛔ A KIT has NO `inventory` block, so passing `inventory` alone sent every
   * kit down the `!inventory` branch below and printed a red "Out of stock" on
   * every card, category page, search result and product page — while the buy
   * button beside it stayed enabled. `undefined` here means "not a kit";
   * `null` means "unlimited". They are not interchangeable.
   */
  kitAvailable?: number | null;
  /**
   * Override the threshold. Leave it unset — the merchant's configured value
   * comes from the store's capabilities, and a hardcoded number here shows the
   * wrong badge on every store that chose a different one.
   */
  lowStockThreshold?: number;
  className?: string;
}

type StockState = 'in' | 'low' | 'out';

/**
 * Stock status pill (in stock / low stock / out of stock) with a colored
 * status dot; derives the label from the product/variant `inventory` prop.
 */
export function StockBadge({
  inventory,
  kitAvailable,
  lowStockThreshold,
  className,
}: StockBadgeProps) {
  const t = useTranslations('productDetail');
  // Merchant-configured, from the channel's capabilities. Falls back to the
  // platform default while the fetch is in flight or if it failed, and resolves
  // to 0 (nothing is ever low) when the merchant turned low-stock warnings off.
  const { capabilities } = useStoreCapabilities();
  // A kit reports from `kitAvailable`; everything else from its inventory row.
  const stock = kitAvailable !== undefined ? kitInventory(kitAvailable) : inventory;
  const { label, state } = getStock(
    stock,
    lowStockThreshold ?? resolveLowStockThreshold(capabilities),
    t
  );

  return (
    <span
      data-state={state}
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        state === 'in' && 'text-primary',
        state === 'low' && 'text-foreground',
        state === 'out' && 'text-destructive',
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'inline-block h-1.5 w-1.5 rounded-full',
          state === 'in' && 'bg-primary',
          state === 'low' && 'bg-foreground/60',
          state === 'out' && 'bg-destructive'
        )}
      />
      {label}
    </span>
  );
}

function getStock(
  inventory: InventoryInfo | null | undefined,
  lowStockThreshold: number,
  t: (key: string) => string
): { label: string; state: StockState } {
  // No stock signal at all. A KIT reaches here only when the caller forgot to
  // pass `kitAvailable` — see the prop comment above.
  if (!inventory) return { label: t('outOfStock'), state: 'out' };

  const { trackingMode, inStock, available } = inventory;

  if (trackingMode === 'DISABLED') return { label: t('unavailable'), state: 'out' };
  // Sold out but still purchasable: the merchant allowed backorders. `inStock`
  // is false at zero even then, so the buy button (canPurchase) is the signal
  // that this is a backorder, not an out-of-stock item. Never print a count here.
  if (!inStock) {
    return inventory.canPurchase === true
      ? { label: t('availableOnBackorder'), state: 'low' }
      : { label: t('outOfStock'), state: 'out' };
  }
  if (trackingMode === 'UNLIMITED') return { label: t('inStock'), state: 'in' };

  // TRACKED — show actual quantity
  if (available <= lowStockThreshold) {
    return { label: t('onlyLeft').replace('{available}', String(available)), state: 'low' };
  }
  return { label: t('availableInStock').replace('{available}', String(available)), state: 'in' };
}
