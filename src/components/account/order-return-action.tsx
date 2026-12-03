'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Order, ReturnEligibility } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { useTranslations } from '@/core/lib/translations';
import { formatLocalDate } from '@/core/lib/format-date';
import { Button } from '@/components/ui/button';
import { ReturnRequestDialog } from './return-request-dialog';

/**
 * Order statuses that can never have something to send back. Only a way to skip
 * a pointless request: the server decides, `getReturnEligibility()` is the
 * source of truth, and a store that has not enabled returns answers
 * `eligible: false` (this renders nothing then).
 */
const NEVER_RETURNABLE = new Set(['DRAFT', 'PENDING', 'ON_HOLD', 'CANCELLED', 'REFUNDED']);

interface OrderReturnActionProps {
  order: Order;
  /** Changes whenever a return was opened or cancelled anywhere, so this re-reads the eligibility. */
  version: number;
  /** A return was opened from this order. */
  onChanged: () => void;
}

/**
 * The "Request a return" button of one order card, shown only while the server
 * says something on this order can still be returned. Mounted when the card is
 * expanded, so a page of 20 orders does not make 20 requests.
 */
export function OrderReturnAction({ order, version, onChanged }: OrderReturnActionProps) {
  const t = useTranslations('account');
  const [eligibility, setEligibility] = useState<ReturnEligibility | null>(null);
  const [open, setOpen] = useState(false);
  const skip = NEVER_RETURNABLE.has(order.status);

  const load = useCallback(
    async (isStale: () => boolean) => {
      try {
        const result = await getClient().getReturnEligibility(order.id);
        if (!isStale()) setEligibility(result);
      } catch {
        // No button when the answer is unavailable: a store without returns, an
        // older API, a dropped connection. Never an error on the order itself.
        if (!isStale()) setEligibility(null);
      }
    },
    [order.id]
  );

  useEffect(() => {
    if (skip) return;
    let stale = false;
    void load(() => stale);
    return () => {
      stale = true;
    };
  }, [load, skip, version]);

  if (skip || !eligibility) return null;

  if (eligibility.eligible) {
    return (
      <div className="border-border border-t pt-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t('returnsRequestButton')}
        </Button>
        <ReturnRequestDialog
          orderId={order.id}
          eligibility={eligibility}
          open={open}
          onOpenChange={setOpen}
          onRequested={onChanged}
        />
      </div>
    );
  }

  if (eligibility.reason === 'WINDOW_EXPIRED' && eligibility.windowEndsAt) {
    const closed = new Date(eligibility.windowEndsAt);
    if (!isNaN(closed.getTime())) {
      return (
        <p className="text-muted-foreground border-border border-t pt-2 text-xs">
          {t('returnsWindowClosed', { date: formatLocalDate(closed) })}
        </p>
      );
    }
  }

  return null;
}
