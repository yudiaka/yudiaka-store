'use client';

import type { CartNudge } from 'brainerce';
import { cn } from '@/core/lib/utils';
import { IconSparkle } from '@/ui/shared/icons';

interface CartNudgesProps {
  nudges: CartNudge[];
  className?: string;
}

/**
 * Discount-rule nudges on the cart page ("add X more for Y");
 * texts come from useCartPage().cart.nudges.
 */
export function CartNudges({ nudges, className }: CartNudgesProps) {
  if (nudges.length === 0) return null;

  return (
    <ul className={cn('space-y-2', className)} aria-label="Cart suggestions">
      {nudges.map((nudge) => (
        <li
          key={nudge.ruleId}
          className="flex items-center gap-2.5 rounded-lg bg-secondary px-3.5 py-2.5 text-sm font-medium whitespace-pre-line text-foreground"
        >
          <span aria-hidden="true" className="shrink-0 text-primary">
            <IconSparkle size={18} />
          </span>
          {nudge.text}
        </li>
      ))}
    </ul>
  );
}
