import type { ProductDiscount } from 'brainerce';
import { cn } from '@/core/lib/utils';

interface DiscountBadgeProps {
  discount?: ProductDiscount | null;
  className?: string;
}

/**
 * Discount-rule badge shown on product cards; text comes from the product's
 * `discount.badgeText` (merchant-configured rule).
 */
export function DiscountBadge({ discount, className }: DiscountBadgeProps) {
  if (!discount) return null;

  return <span className={cn('badge-primary', className)}>{discount.badgeText}</span>;
}
