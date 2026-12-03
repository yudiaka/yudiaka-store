'use client';

import { formatPrice } from 'brainerce';
import { useStoreInfo, useCart } from '@/core/providers/store-provider';
import { useCurrency } from '@/core/lib/use-currency';
import { useTranslations } from '@/core/lib/translations';
import { cn } from '@/core/lib/utils';
import { IconTruck, IconCheck } from '@/ui/shared/icons';

interface FreeShippingBarProps {
  className?: string;
}

/**
 * Free-shipping progress on the cart page ("add X more for free shipping");
 * threshold from useStoreInfo().upsell, subtotal from useCart().totals.
 * Custom meter (track + forest fill) instead of the semantic <progress>.
 */
export function FreeShippingBar({ className }: FreeShippingBarProps) {
  // Hooks must be called unconditionally and in the same order on every
  // render — keep all of them above any early `return null` branch.
  const t = useTranslations('cart');
  const { storeInfo } = useStoreInfo();
  const { totals } = useCart();
  const currency = useCurrency();

  const upsell = storeInfo?.upsell;
  const threshold = upsell?.freeShippingThreshold;
  const enabled = upsell?.freeShippingBarEnabled !== false;

  // Don't render if disabled or no threshold configured
  if (!enabled || !threshold || threshold <= 0) return null;

  const subtotal = totals.subtotal;
  const remaining = Math.max(0, threshold - subtotal);
  const qualified = remaining <= 0;
  const percent = Math.min(100, Math.round((subtotal / threshold) * 100));

  if (qualified) {
    return (
      <p
        className={cn(
          'flex items-center gap-2 rounded-lg bg-secondary px-3.5 py-2.5 text-sm font-semibold text-primary',
          className
        )}
      >
        <IconCheck size={18} />
        {t('freeShippingQualified')}
      </p>
    );
  }

  return (
    <div className={cn('rounded-lg bg-secondary px-3.5 py-3', className)}>
      <p className="flex items-center gap-2 text-sm font-medium text-foreground">
        <span aria-hidden="true" className="text-primary">
          <IconTruck size={18} />
        </span>
        {t('freeShippingRemaining', {
          amount: formatPrice(remaining, { currency }) as string,
        })}
      </p>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-2.5 h-2 overflow-hidden rounded-full bg-background"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
