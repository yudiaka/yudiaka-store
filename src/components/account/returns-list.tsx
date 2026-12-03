'use client';

import { useCallback, useEffect, useState } from 'react';
import type { CustomerReturn, ReturnStatus } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { useTranslations } from '@/core/lib/translations';
import { formatLocalDate } from '@/core/lib/format-date';
import { cn } from '@/core/lib/utils';

/** Returns fetched per page. The API caps `limit` at 50. */
const PAGE_SIZE = 10;

/** Badge colour and label key per status. The API sends the status UPPERCASE and verbatim. */
const STATUS: Record<ReturnStatus, { className: string; labelKey: string }> = {
  REQUESTED: {
    className: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/30 dark:text-yellow-400',
    labelKey: 'returnsStatusRequested',
  },
  APPROVED: {
    className: 'bg-blue-100 text-blue-800 dark:bg-blue-950/30 dark:text-blue-400',
    labelKey: 'returnsStatusApproved',
  },
  DECLINED: {
    className: 'bg-red-100 text-red-800 dark:bg-red-950/30 dark:text-red-400',
    labelKey: 'returnsStatusDeclined',
  },
  RECEIVED: {
    className: 'bg-purple-100 text-purple-800 dark:bg-purple-950/30 dark:text-purple-400',
    labelKey: 'returnsStatusReceived',
  },
  COMPLETED: {
    className: 'bg-green-100 text-green-800 dark:bg-green-950/30 dark:text-green-400',
    labelKey: 'returnsStatusCompleted',
  },
  CANCELLED: {
    className: 'bg-muted text-muted-foreground',
    labelKey: 'returnsStatusCancelled',
  },
};

interface ReturnsListProps {
  /** Changes whenever a return was opened or cancelled anywhere, so the list reloads. */
  version: number;
  /** A return was cancelled from this list. */
  onChanged: () => void;
  className?: string;
}

/**
 * "My returns": every return the signed-in customer opened, with its status, the
 * merchant's message when it was declined, and a cancel button while it still
 * waits for the merchant. Renders nothing until the customer has opened one, so
 * it is mounted unconditionally on the account page and hides itself.
 */
export function ReturnsList({ version, onChanged, className }: ReturnsListProps) {
  const t = useTranslations('account');
  const tp = useTranslations('products');
  const tc = useTranslations('common');
  const [returns, setReturns] = useState<CustomerReturn[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const load = useCallback(async (pageToLoad: number, append: boolean) => {
    if (append) setLoadingMore(true);
    try {
      const result = await getClient().getMyReturns({ page: pageToLoad, limit: PAGE_SIZE });
      setReturns((prev) => (append ? [...prev, ...result.data] : result.data));
      setPage(result.meta.page);
      setTotalPages(result.meta.totalPages);
    } catch {
      // A failed read must not blank what is on screen, and a store without
      // returns (or an older API) must not show an error on the account page.
    } finally {
      if (append) setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    void load(1, false);
  }, [load, version]);

  async function cancel(id: string) {
    if (cancellingId) return;
    setCancellingId(id);
    setCancelError(null);
    try {
      const updated = await getClient().cancelMyReturn(id);
      setReturns((prev) => prev.map((r) => (r.id === id ? updated : r)));
      onChanged();
    } catch {
      // 409: the merchant decided in the meantime. Show it as it is now.
      setCancelError(t('returnsCancelError'));
      void load(1, false);
    } finally {
      setCancellingId(null);
    }
  }

  if (returns.length === 0) return null;

  return (
    <div className={className}>
      <h2 className="text-foreground mb-4 text-lg font-semibold">{t('returnsTitle')}</h2>
      {cancelError && (
        <p role="alert" className="text-destructive mb-3 text-sm">
          {cancelError}
        </p>
      )}
      <div className="space-y-3">
        {returns.map((item) => {
          const style = STATUS[item.status] ?? STATUS.REQUESTED;
          const requested = new Date(item.requestedAt);
          return (
            <div key={item.id} className="border-border space-y-2 rounded-lg border p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-foreground text-sm font-semibold">
                  {t('returnsNumber', { number: item.number })}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                    style.className
                  )}
                >
                  {t(style.labelKey)}
                </span>
              </div>

              <p className="text-muted-foreground text-xs">
                {item.orderNumber ? `${t('returnsForOrder', { order: item.orderNumber })} · ` : ''}
                {!isNaN(requested.getTime())
                  ? t('returnsRequestedOn', { date: formatLocalDate(requested) })
                  : ''}
                {' · '}
                {item.resolution === 'EXCHANGE' ? t('returnsKindExchange') : t('returnsKindRefund')}
              </p>

              <ul className="space-y-0.5">
                {item.items.map((line) => (
                  <li key={line.id} className="text-foreground text-sm">
                    {line.name}{' '}
                    <span className="text-muted-foreground">
                      {tc('qty')} {line.quantity}
                    </span>
                  </li>
                ))}
              </ul>

              {item.status === 'DECLINED' && item.declineMessage && (
                <div className="bg-muted/50 rounded-md p-3">
                  <p className="text-foreground text-xs font-medium">
                    {t('returnsDeclineMessage')}
                  </p>
                  <p className="text-muted-foreground whitespace-pre-wrap text-sm">
                    {item.declineMessage}
                  </p>
                </div>
              )}

              {item.status === 'APPROVED' && (
                <p className="text-muted-foreground text-xs">{t('returnsApprovedHint')}</p>
              )}
              {item.status === 'COMPLETED' && (
                <p className="text-muted-foreground text-xs">
                  {item.resolution === 'EXCHANGE'
                    ? t('returnsCompletedExchange')
                    : t('returnsCompletedRefund')}
                </p>
              )}

              {item.status === 'REQUESTED' && (
                <button
                  type="button"
                  onClick={() => cancel(item.id)}
                  disabled={cancellingId !== null}
                  className="border-border text-foreground hover:bg-muted rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {cancellingId === item.id ? t('returnsCancelling') : t('returnsCancelRequest')}
                </button>
              )}
            </div>
          );
        })}

        {page < totalPages && (
          <button
            type="button"
            onClick={() => load(page + 1, true)}
            disabled={loadingMore}
            className="border-border text-foreground hover:bg-muted w-full rounded-lg border px-6 py-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingMore ? tc('loading') : tp('loadMore')}
          </button>
        )}
      </div>
    </div>
  );
}
