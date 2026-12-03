'use client';

import { formatPrice } from 'brainerce';
import { useCurrency } from '@/core/lib/use-currency';
import { useTranslations } from '@/core/lib/translations';
import { useStoreInfo } from '@/core/providers/store-provider';
import { cn } from '@/core/lib/utils';

interface PriceDisplayProps {
  price: string | number;
  salePrice?: string | number | null;
  currency?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const CURRENT: Record<NonNullable<PriceDisplayProps['size']>, string> = {
  sm: 'text-sm font-semibold',
  md: 'text-base font-semibold',
  lg: 'text-2xl font-semibold',
};
const STRUCK: Record<NonNullable<PriceDisplayProps['size']>, string> = {
  sm: 'text-xs',
  md: 'text-sm',
  lg: 'text-base',
};

/**
 * Price renderer used by cards, product page and recommendations; computes
 * sale state + discount % from props (currency via useCurrency()).
 * Never hardcode currency symbols — formatPrice handles them.
 */
export function PriceDisplay({
  price,
  salePrice,
  currency,
  className,
  size = 'md',
}: PriceDisplayProps) {
  const currencyCode = useCurrency(currency);
  const { storeInfo } = useStoreInfo();
  const t = useTranslations('common');

  const basePrice = typeof price === 'string' ? parseFloat(price) : price;
  const sale =
    salePrice != null ? (typeof salePrice === 'string' ? parseFloat(salePrice) : salePrice) : null;
  const isOnSale = sale !== null && sale < basePrice;

  const discountPercent =
    isOnSale && basePrice > 0 ? Math.round(((basePrice - sale!) / basePrice) * 100) : 0;

  // FX overlay disclosure (see core/lib/display-price.ts): `currency` is the
  // region-converted DISPLAY currency when it differs from the store's own
  // base currency. Whether the shopper is charged in that currency (Stripe) or in
  // the base currency (any other provider) is only known at checkout, so every
  // converted price keeps a neutral "estimated" cue.
  const isConverted = !!currency && !!storeInfo?.currency && currency !== storeInfo.currency;

  return (
    <span data-size={size} className={cn('inline-flex flex-wrap items-baseline gap-2', className)}>
      {isOnSale ? (
        <>
          <span className={cn(CURRENT[size], 'text-foreground')}>
            {formatPrice(sale!, { currency: currencyCode }) as string}
          </span>
          <s className={cn(STRUCK[size], 'text-muted-foreground')}>
            {formatPrice(basePrice, { currency: currencyCode }) as string}
          </s>
          {discountPercent > 0 && (
            <span className="badge-destructive self-center">-{discountPercent}%</span>
          )}
        </>
      ) : (
        <span className={cn(CURRENT[size], 'text-foreground')}>
          {formatPrice(basePrice, { currency: currencyCode }) as string}
        </span>
      )}
      {isConverted && (
        <span
          className="text-muted-foreground cursor-help self-center text-xs font-normal underline decoration-dotted"
          title={t('estimatedPriceTooltip', {
            currency: currencyCode,
            baseCurrency: storeInfo!.currency,
          })}
        >
          {t('estimatedPrice')}
        </span>
      )}
    </span>
  );
}
