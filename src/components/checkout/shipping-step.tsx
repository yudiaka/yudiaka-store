'use client';

import type { ShippingRate } from 'brainerce';
import { formatPrice } from 'brainerce';
import { useTranslations } from '@/core/lib/translations';
import { useCurrency } from '@/core/lib/use-currency';
import { cn } from '@/core/lib/utils';

interface ShippingStepProps {
  rates: ShippingRate[];
  selectedRateId: string | null;
  onSelect: (rateId: string) => void;
  loading?: boolean;
  /**
   * Currency to print the prices in, with `amountScale` the multiplier from the store currency
   * (`checkout.presentment.fxChargingRate`). Rates arrive in the store currency; a checkout charged in
   * the region currency passes both so the list reads in the same currency as the summary beside it.
   */
  currency?: string;
  amountScale?: number;
  className?: string;
}

/**
 * Live carrier rates arrive labelled with the carrier's own service identifier
 * — `USPS PriorityMailInternational`, `USAExportPBA USAExportStandard` — which
 * answers a question no shopper asked. They are choosing between how fast and
 * how much, so we render `speedTier` in the store's own language instead.
 *
 * Manual zone rates carry no `speedTier`: the merchant named those deliberately,
 * so those keep `rate.name` exactly as written.
 */
const TIER_KEYS = {
  cheapest: 'shippingTierCheapest',
  balanced: 'shippingTierBalanced',
  fastest: 'shippingTierFastest',
} as const;

export function ShippingStep({
  rates,
  selectedRateId,
  onSelect,
  loading = false,
  currency: currencyOverride,
  amountScale,
  className,
}: ShippingStepProps) {
  const t = useTranslations('checkout');
  const tc = useTranslations('common');
  const storeCurrency = useCurrency();
  const currency = currencyOverride ?? storeCurrency;

  if (rates.length === 0) {
    return (
      <div className={cn('py-8 text-center', className)}>
        <svg
          className="text-muted-foreground mx-auto mb-3 h-10 w-10"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
          />
        </svg>
        <p className="text-muted-foreground text-sm">{t('noShippingOptions')}</p>
        <p className="text-muted-foreground mt-1 text-xs">{t('noShippingOptionsHint')}</p>
      </div>
    );
  }

  // A rate with `requiresPickupPoint` delivers to a carrier point the shopper picks next, the rest
  // deliver to the address. Headings appear only when the shopper actually has both to choose from.
  const pickupRates = rates.filter((rate) => rate.requiresPickupPoint);
  const homeRates = rates.filter((rate) => !rate.requiresPickupPoint);
  const grouped = pickupRates.length > 0 && homeRates.length > 0;

  const renderRate = (rate: ShippingRate) => {
    const price = parseFloat(rate.price);
    const isFree = price === 0;
    // Same arithmetic the checkout uses for its shipping row (store amount times the pinned charging rate,
    // to the cent), so the figure here is the one the summary shows once the rate is picked.
    const shownPrice = amountScale != null ? Math.round(price * amountScale * 100) / 100 : price;
    const isSelected = selectedRateId === rate.id;
    const label = rate.speedTier ? t(TIER_KEYS[rate.speedTier]) : rate.name;

    return (
      <button
        key={rate.id}
        type="button"
        onClick={() => onSelect(rate.id)}
        disabled={loading}
        className={cn(
          'flex w-full items-center gap-4 rounded border px-4 py-3 text-start transition-colors',
          isSelected
            ? 'border-primary bg-primary/5'
            : 'border-border hover:border-muted-foreground',
          loading && 'cursor-not-allowed opacity-60'
        )}
      >
        {/* Radio indicator */}
        <div
          className={cn(
            'flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2',
            isSelected ? 'border-primary' : 'border-muted-foreground/40'
          )}
        >
          {isSelected && <div className="bg-primary h-2 w-2 rounded-full" />}
        </div>

        {/* Rate info */}
        <div className="min-w-0 flex-1">
          <p className="text-foreground text-sm font-medium">{label}</p>
          {rate.description && (
            <p className="text-muted-foreground mt-0.5 text-xs">{rate.description}</p>
          )}
          {rate.estimatedDays != null && (
            <p className="text-muted-foreground mt-0.5 text-xs">
              {t('estimatedDelivery')} {rate.estimatedDays}{' '}
              {rate.estimatedDays === 1 ? tc('day') : tc('days')}
            </p>
          )}
        </div>

        {/* Price */}
        <span
          className={cn(
            'flex-shrink-0 text-sm font-medium',
            isFree ? 'text-primary' : 'text-foreground'
          )}
        >
          {isFree ? tc('free') : (formatPrice(shownPrice, { currency }) as string)}
        </span>
      </button>
    );
  };

  if (!grouped) {
    return <div className={cn('space-y-3', className)}>{rates.map(renderRate)}</div>;
  }

  return (
    <div className={cn('space-y-6', className)}>
      <section className="space-y-3">
        <h3 className="text-foreground text-sm font-semibold">{t('shippingGroupHome')}</h3>
        {homeRates.map(renderRate)}
      </section>
      <section className="space-y-3">
        <h3 className="text-foreground text-sm font-semibold">{t('shippingGroupPickup')}</h3>
        {pickupRates.map(renderRate)}
      </section>
    </div>
  );
}
