'use client';

import { useState, useEffect } from 'react';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import type { Order, OrderStatus, OrderDownloadLink } from 'brainerce';
import { formatPrice } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { useCurrency } from '@/core/lib/use-currency';
import { useTranslations } from '@/core/lib/translations';
import { formatLocalDate } from '@/core/lib/format-date';
import { cn } from '@/core/lib/utils';
import { OrderCustomizations } from './order-customizations';
import { OrderStatusTimeline, ORDER_STATUS_LABEL_KEYS } from './order-status-timeline';
import { orderLineBrands } from '@/core/lib/sdk-compat';
import { OrderShippingBlock } from './order-shipping-block';
import { OrderPaymentBlock } from './order-payment-block';
import { OrderReturnAction } from './order-return-action';

/**
 * Badge colour per order status. The API sends the status UPPERCASE and
 * verbatim, so these keys are uppercase too. Do NOT lowercase `order.status`
 * before the lookup: every row would miss and render as "Pending".
 * Labels come from ORDER_STATUS_LABEL_KEYS so the two stay in step.
 */
const STATUS_STYLES: Record<OrderStatus, string> = {
  DRAFT: 'bg-muted text-muted-foreground',
  PENDING: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-950/30 dark:text-yellow-400',
  PROCESSING: 'bg-blue-100 text-blue-800 dark:bg-blue-950/30 dark:text-blue-400',
  ON_HOLD: 'bg-amber-100 text-amber-800 dark:bg-amber-950/30 dark:text-amber-400',
  PAID: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-400',
  SHIPPED: 'bg-purple-100 text-purple-800 dark:bg-purple-950/30 dark:text-purple-400',
  DELIVERED: 'bg-green-100 text-green-800 dark:bg-green-950/30 dark:text-green-400',
  COMPLETED: 'bg-green-100 text-green-800 dark:bg-green-950/30 dark:text-green-400',
  FULFILLED: 'bg-teal-100 text-teal-800 dark:bg-teal-950/30 dark:text-teal-400',
  CANCELLED: 'bg-red-100 text-red-800 dark:bg-red-950/30 dark:text-red-400',
  REFUNDED: 'bg-orange-100 text-orange-800 dark:bg-orange-950/30 dark:text-orange-400',
  PARTIALLY_REFUNDED: 'bg-orange-100 text-orange-800 dark:bg-orange-950/30 dark:text-orange-400',
};

interface OrderHistoryProps {
  orders: Order[];
  /** True while another page exists (`meta.page < meta.totalPages`). */
  hasMore?: boolean;
  /** True while the next page is in flight. */
  loadingMore?: boolean;
  /** Fetch and append the next page. Omit to render without pagination. */
  onLoadMore?: () => void;
  /**
   * Turns on "Request a return" for a SIGNED-IN customer's own orders (the account page). Leave it
   * out wherever the viewer may be a guest (the order-status lookup): a guest cannot open a return.
   * `version` changes whenever a return was opened or cancelled, so the cards re-check what can
   * still be returned; `onChanged` is how a card reports one.
   */
  returns?: { version: number; onChanged: () => void };
  className?: string;
}

export function OrderHistory({
  orders,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  returns,
  className,
}: OrderHistoryProps) {
  const t = useTranslations('account');
  const tp = useTranslations('products');
  const tc = useTranslations('common');
  // Only the genuinely-empty history hits this branch. Appending a page can
  // never shrink the list, so the empty state cannot flash mid-pagination.
  if (orders.length === 0) {
    return (
      <div className={cn('py-12 text-center', className)}>
        <svg
          className="text-muted-foreground mx-auto mb-3 h-12 w-12"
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
        <h3 className="text-foreground text-lg font-semibold">{t('noOrders')}</h3>
        <p className="text-muted-foreground mt-1 text-sm">{t('noOrdersDesc')}</p>
      </div>
    );
  }

  return (
    <div className={cn('space-y-4', className)}>
      {orders.map((order) => (
        <OrderCard key={order.id} order={order} returns={returns} />
      ))}

      {/* Auto-hides on the last page: `hasMore` is false when
          meta.page === meta.totalPages, which is also the single-page case. */}
      {hasMore && onLoadMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={loadingMore}
          className="border-border text-foreground hover:bg-muted w-full rounded-lg border px-6 py-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loadingMore ? tc('loading') : tp('loadMore')}
        </button>
      )}
    </div>
  );
}

function OrderCard({ order, returns }: { order: Order; returns?: OrderHistoryProps['returns'] }) {
  const t = useTranslations('account');
  const tc = useTranslations('common');
  const [expanded, setExpanded] = useState(false);
  const statusLabelKey = ORDER_STATUS_LABEL_KEYS[order.status] || 'statusPending';
  const statusClassName = STATUS_STYLES[order.status] || STATUS_STYLES.PENDING;
  const currency = useCurrency(order.currency);
  const totalAmount = order.totalAmount || order.total || '0';

  return (
    <div className="border-border overflow-hidden rounded-lg border">
      {/* Order header */}
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="hover:bg-muted/50 flex w-full items-center justify-between p-4 text-start transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-foreground text-sm font-semibold">
              {order.orderNumber || `${t('orderPrefix')} ${order.id.slice(0, 8)}`}
            </span>
            <span
              className={cn(
                'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                statusClassName
              )}
            >
              {t(statusLabelKey)}
            </span>
          </div>
          <div className="text-muted-foreground mt-1 flex items-center gap-4 text-xs">
            <span>
              {order.createdAt && !isNaN(new Date(order.createdAt).getTime())
                ? formatLocalDate(order.createdAt, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })
                : ''}
            </span>
            <span>
              {order.items.length} {order.items.length === 1 ? tc('item') : tc('items')}
            </span>
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center gap-3">
          <span className="text-foreground text-sm font-semibold">
            {formatPrice(parseFloat(totalAmount), { currency }) as string}
          </span>
          <svg
            className={cn(
              'text-muted-foreground h-4 w-4 transition-transform',
              expanded && 'rotate-180'
            )}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </button>

      {/* Expanded order items */}
      {expanded && (
        <div className="border-border bg-muted/30 space-y-3 border-t px-4 py-3">
          {order.items.map((item, index) => (
            <div key={`${item.productId}-${index}`} className="space-y-1">
              <div className="flex items-center gap-3">
                <div className="bg-muted relative h-10 w-10 flex-shrink-0 overflow-hidden rounded">
                  {item.image ? (
                    <Image
                      src={item.image}
                      alt={item.name || t('productFallback')}
                      fill
                      sizes="40px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="text-muted-foreground absolute inset-0 flex items-center justify-center">
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.5}
                          d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                        />
                      </svg>
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-foreground truncate text-sm">
                    {item.name || t('productFallback')}
                  </p>
                  {/* The product's brands as they were at the sale. Absent on old orders
                      and on products without a brand, so nothing renders for those. */}
                  {(orderLineBrands(item)?.length ?? 0) > 0 && (
                    <p className="text-muted-foreground truncate text-xs">
                      {orderLineBrands(item)!
                        .map((brand) => brand.name)
                        .join(', ')}
                    </p>
                  )}
                  <p className="text-muted-foreground text-xs">
                    {tc('qty')} {item.quantity}
                  </p>
                </div>

                <span className="text-foreground flex-shrink-0 text-sm">
                  {formatPrice(parseFloat(item.price), { currency }) as string}
                </span>
              </div>

              {item.customizations && <OrderCustomizations customizations={item.customizations} />}
            </div>
          ))}

          <OrderStatusTimeline history={order.statusHistory} />
          <OrderShippingBlock order={order} />
          <OrderPaymentBlock order={order} />

          {/* The shopper's own checkout note, read-only */}
          {order.notes && (
            <div className="border-border border-t pt-2">
              <p className="text-foreground text-sm font-medium">{t('orderNotes')}</p>
              <p className="text-muted-foreground whitespace-pre-wrap text-sm">{order.notes}</p>
            </div>
          )}

          {/* Downloads section */}
          {order.hasDownloads && <OrderDownloads orderId={order.id} />}

          {/* Returns: only for a signed-in customer's own order, and only while the
              server says something on it can still be returned. */}
          {returns && (
            <OrderReturnAction
              order={order}
              version={returns.version}
              onChanged={returns.onChanged}
            />
          )}

          <OrderFinancialSummary order={order} currency={currency} />
        </div>
      )}
    </div>
  );
}

function OrderDownloads({ orderId }: { orderId: string }) {
  const t = useTranslations('account');
  const [downloads, setDownloads] = useState<OrderDownloadLink[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function fetch() {
      try {
        const client = getClient();
        const links = await client.getOrderDownloads(orderId);
        if (!cancelled) setDownloads(links);
      } catch {
        if (!cancelled) setDownloads([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetch();
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  if (loading) {
    return (
      <div className="border-border border-t pt-2">
        <p className="text-muted-foreground animate-pulse text-xs">{t('downloads')}...</p>
      </div>
    );
  }

  if (!downloads || downloads.length === 0) return null;

  return (
    <div className="border-border space-y-2 border-t pt-2">
      <p className="text-foreground text-sm font-medium">{t('downloads')}</p>
      {downloads.map((link, idx) => (
        <div key={idx} className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-foreground truncate text-sm">{link.fileName}</p>
            <p className="text-muted-foreground text-xs">
              {link.productName}
              {' · '}
              {link.downloadLimit != null
                ? `${link.downloadsUsed}/${link.downloadLimit} ${t('downloadsRemaining')}`
                : t('unlimitedDownloads')}
              {' · '}
              {link.expiresAt
                ? `${t('expiresAt')} ${formatLocalDate(link.expiresAt)}`
                : t('noExpiry')}
            </p>
          </div>
          <a
            href={link.downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-primary text-primary-foreground flex-shrink-0 rounded px-3 py-1 text-xs font-medium hover:opacity-90"
          >
            {t('downloadFile')}
          </a>
        </div>
      ))}
    </div>
  );
}

function OrderFinancialSummary({ order, currency }: { order: Order; currency: string }) {
  const tc = useTranslations('common');
  const totalAmount = order.totalAmount || order.total || '0';
  const subtotal = order.subtotal ? parseFloat(order.subtotal) : null;
  const ruleAmt = order.ruleDiscountAmount ? parseFloat(order.ruleDiscountAmount) : 0;
  const couponAmt = order.couponDiscount ? parseFloat(order.couponDiscount) : 0;
  const shipping = order.shippingAmount ? parseFloat(order.shippingAmount) : 0;
  // Inclusive (VAT) orders persist taxAmount=0; the real VAT lives on the
  // breakdown. Surface whichever is present (mirror of TaxDisplay).
  const explicitTax = order.taxAmount ? parseFloat(order.taxAmount) : 0;
  const taxIncluded = !!order.taxBreakdown?.pricesIncludeTax;
  const tax =
    explicitTax > 0
      ? explicitTax
      : typeof order.taxBreakdown?.totalTax === 'number'
        ? order.taxBreakdown.totalTax
        : 0;
  // One row per applied rate. Guard every field: this is a frozen snapshot and
  // an older order can carry rows without a name or an amount.
  const taxRows = (order.taxBreakdown?.breakdown ?? []).filter(
    (row): row is { name: string; rate: number; amount: number } =>
      !!row &&
      typeof row.name === 'string' &&
      row.name.length > 0 &&
      typeof row.amount === 'number' &&
      Number.isFinite(row.amount)
  );
  const rules = order.appliedDiscounts;

  const hasBreakdown = subtotal !== null && subtotal > 0;

  if (!hasBreakdown) {
    return (
      <div className="border-border flex items-center justify-between border-t pt-2">
        <span className="text-muted-foreground text-sm font-medium">{tc('total')}</span>
        <span className="text-foreground text-sm font-semibold">
          {formatPrice(parseFloat(totalAmount), { currency }) as string}
        </span>
      </div>
    );
  }

  return (
    <div className="border-border space-y-1 border-t pt-2 text-sm">
      <div className="flex items-center justify-between">
        <span className="text-muted-foreground">{tc('subtotal')}</span>
        <span className="text-foreground">{formatPrice(subtotal, { currency }) as string}</span>
      </div>

      {rules && rules.length > 0
        ? rules.map((rule) => (
            <div key={rule.ruleId} className="flex items-center justify-between">
              <span className="text-muted-foreground">{rule.ruleName}</span>
              <span className="text-destructive">
                -{formatPrice(parseFloat(rule.discountAmount || '0'), { currency }) as string}
              </span>
            </div>
          ))
        : ruleAmt > 0 && (
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{tc('generalDiscount')}</span>
              <span className="text-destructive">
                -{formatPrice(ruleAmt, { currency }) as string}
              </span>
            </div>
          )}

      {order.couponCode && couponAmt > 0 && (
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">
            {tc('orderDiscountWithOffers')} ({order.couponCode})
          </span>
          <span className="text-destructive">
            -{formatPrice(couponAmt, { currency }) as string}
          </span>
        </div>
      )}

      {shipping > 0 && (
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">{tc('shipping')}</span>
          <span className="text-foreground">{formatPrice(shipping, { currency }) as string}</span>
        </div>
      )}

      {/* `breakdown` holds ONE ROW PER TAX. A Quebec order carries GST and QST
          and both have to appear. Name the tax whenever there is one to name —
          the checkout this shopper just paid through prints "GST", so printing
          "Tax" back to them here for the same order reads as a different figure.
          An order frozen before breakdowns existed carries no printable row and
          still falls back to the single combined line. */}
      {tax > 0 &&
        (taxRows.length > 0 ? (
          taxRows.map((row, i) => (
            <div key={`${row.name}-${i}`} className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {row.name}
                {taxIncluded ? ` (${tc('inclSuffix')})` : ''}
              </span>
              <span className="text-foreground">
                {formatPrice(row.amount, { currency }) as string}
              </span>
            </div>
          ))
        ) : (
          <div className="flex items-center justify-between">
            <span className="text-muted-foreground">{taxIncluded ? tc('taxIncl') : tc('tax')}</span>
            <span className="text-foreground">{formatPrice(tax, { currency }) as string}</span>
          </div>
        ))}

      <div className="border-border flex items-center justify-between border-t pt-1">
        <span className="text-foreground font-medium">{tc('total')}</span>
        <span className="text-foreground font-semibold">
          {formatPrice(parseFloat(totalAmount), { currency }) as string}
        </span>
      </div>

      {/* Order history is the record a customer checks a card statement
          against, months later. A total with no gift-card line is the one that
          makes them think they were charged twice. */}
      {order.tenders && order.tenders.length > 0 && (
        <>
          {order.tenders.map((tender) => (
            <div key={tender.id} className="flex items-center justify-between">
              <span className="text-muted-foreground">
                {tender.giftCard?.codeLast4
                  ? `${tc('giftCard')} ····${tender.giftCard.codeLast4}`
                  : tc('giftCard')}
              </span>
              <span className="text-primary">
                -{formatPrice(parseFloat(tender.amountBase), { currency }) as string}
              </span>
            </div>
          ))}
          <div className="border-border flex items-center justify-between border-t pt-1">
            <span className="text-foreground font-medium">{tc('amountCharged')}</span>
            <span className="text-foreground font-semibold">
              {
                formatPrice(
                  order.tenders.reduce(
                    (due, tn) => due - parseFloat(tn.amountBase),
                    parseFloat(totalAmount)
                  ),
                  { currency }
                ) as string
              }
            </span>
          </div>
        </>
      )}
    </div>
  );
}
