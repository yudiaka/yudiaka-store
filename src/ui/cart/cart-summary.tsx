'use client';

import { formatPrice } from 'brainerce';
import { useTranslations } from '@/core/lib/translations';
import { useCart } from '@/core/providers/store-provider';
import { TaxEstimateLine } from '@/ui/cart/tax-estimate-line';
import { useCurrency } from '@/core/lib/use-currency';
import { cn } from '@/core/lib/utils';

interface CartSummaryProps {
  className?: string;
}

/**
 * Order summary (subtotal, rule/coupon discounts, shipping, tax note, total);
 * all figures come from useCart().totals and useCart().cart. Every discount
 * branch is kept — merchants rely on the per-rule breakdown.
 */
export function CartSummary({ className }: CartSummaryProps) {
  const t = useTranslations('cart');
  const tc = useTranslations('common');
  const { totals, cart } = useCart();
  const currency = useCurrency();

  const rules = cart?.appliedDiscounts;
  const ruleAmt = cart?.ruleDiscountAmount ? parseFloat(cart.ruleDiscountAmount) : 0;
  const couponAmt = totals.discount - ruleAmt;

  return (
    <section className={cn(className)}>
      <h3 className="mb-4 font-sans text-base font-semibold">{t('orderSummary')}</h3>

      <dl className="space-y-2.5 text-sm">
        {/* Subtotal */}
        <div className="flex items-center justify-between gap-4">
          <dt className="text-muted-foreground">{tc('subtotal')}</dt>
          <dd className="font-medium">{formatPrice(totals.subtotal, { currency }) as string}</dd>
        </div>

        {/* Rule discounts - show each rule by name */}
        {rules && rules.length > 0
          ? rules.map((rule) => (
              <div key={rule.ruleId} className="flex items-center justify-between gap-4">
                <dt className="text-primary">{rule.ruleName}</dt>
                <dd className="font-medium text-primary">
                  -{formatPrice(parseFloat(rule.discountAmount), { currency }) as string}
                </dd>
              </div>
            ))
          : ruleAmt > 0 && (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-primary">{tc('generalDiscount')}</dt>
                <dd className="font-medium text-primary">
                  -{formatPrice(ruleAmt, { currency }) as string}
                </dd>
              </div>
            )}

        {/* Coupon discount */}
        {cart?.couponCode && couponAmt > 0 && (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-primary">
              {tc('couponDiscount')} ({cart.couponCode})
            </dt>
            <dd className="font-medium text-primary">
              -{formatPrice(couponAmt, { currency }) as string}
            </dd>
          </div>
        )}

        {/* Fallback: generic discount when no breakdown available */}
        {totals.discount > 0 &&
          ruleAmt <= 0 &&
          !cart?.couponCode &&
          (!rules || rules.length === 0) && (
            <div className="flex items-center justify-between gap-4">
              <dt className="text-primary">{tc('discount')}</dt>
              <dd className="font-medium text-primary">
                -{formatPrice(totals.discount, { currency }) as string}
              </dd>
            </div>
          )}

        {/* Shipping */}
        {totals.shipping > 0 && (
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted-foreground">{tc('shipping')}</dt>
            <dd className="font-medium">{formatPrice(totals.shipping, { currency }) as string}</dd>
          </div>
        )}

        {/* Tax: a real estimate when the store has a rate for the buyer's
            country, and the original "calculated at checkout" row otherwise. */}
        <TaxEstimateLine />

        {/* Total */}
        <div className="flex items-center justify-between gap-4 border-t pt-3">
          <dt className="text-base font-semibold text-foreground">{tc('total')}</dt>
          <dd className="text-lg font-bold text-foreground">
            {formatPrice(totals.total, { currency }) as string}
          </dd>
        </div>
      </dl>
    </section>
  );
}
