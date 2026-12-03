'use client';

import { Link } from '@/core/lib/navigation';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import { NoPhotoTile } from '@/ui/shared/no-photo-tile';
import type { AutomaticRecommendationItem, ProductRecommendation } from 'brainerce';
import { PriceDisplay } from '@/ui/product/price-display';
import { useRecommendationCard } from '@/core/hooks/use-recommendation-tracking';
import { cn } from '@/core/lib/utils';

/**
 * A manual card or a card of an automatic group. A section is ALWAYS one group:
 * never put manual and automatic cards in the same `items` list, and give each its
 * own heading (`recommendedForYou`, `frequentlyBoughtTogether`, `productsYouMayLike`).
 */
type RecommendationItem = ProductRecommendation | AutomaticRecommendationItem;

interface RecommendationCardProps {
  item: RecommendationItem;
  className?: string;
}

function RecommendationCard({ item, className }: RecommendationCardProps) {
  // Impression (50% visible for 1 second, once) and click, only for a card with a `recToken`.
  const { ref, onClick } = useRecommendationCard<HTMLDivElement>({ recToken: item.recToken });
  const firstImage = item.images?.[0];
  const imageUrl = typeof firstImage === 'string' ? firstImage : firstImage?.url || null;
  const slug = item.slug || item.id;
  // ⛔ NOT region-converted, and it cannot be. `ProductRecommendation` is a
  // trimmed shape that carries `basePrice` / `salePrice` only: the backend
  // attaches no displayPrice/displayCurrency to it, so there is no converted
  // amount to render and converting here would mean inventing an FX rate.
  // These tiles stay in the store currency on a multi-region store. Do not
  // "fix" it with a client-side conversion.
  const basePrice = parseFloat(item.basePrice);
  const salePrice = item.salePrice ? parseFloat(item.salePrice) : undefined;
  const isOnSale = salePrice != null && salePrice < basePrice;
  // ⛔ No price on a KIT tile. The recommendations endpoint does not resolve
  // kits, so `item.basePrice` here is the kit's stored PLACEHOLDER — right only
  // for FIXED pricing and wrong for every SUM / SUM_MINUS_PERCENT kit. Showing
  // it would quote a price the product page then contradicts. The tile still
  // links through, and the product page reads the resolved price from the API.
  // Do NOT recompute a kit price on the client.
  const priceIsUnresolved = item.type === 'KIT';

  return (
    <div ref={ref} className={className}>
      <Link
        href={`/products/${slug}`}
        onClick={onClick}
        className="card card-hover group block h-full overflow-hidden"
      >
        {/* `relative` + `aspect-square` are layout-critical for next/image fill */}
        <span className="bg-secondary relative block aspect-square overflow-hidden">
          {imageUrl ? (
            <Image
              src={imageUrl}
              alt={item.name}
              fill
              sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
              className="img-zoom object-cover"
            />
          ) : (
            <NoPhotoTile name={item.name} />
          )}
        </span>
        <span className="block space-y-1 p-4">
          <span className="text-foreground group-hover:text-primary block text-sm font-semibold leading-snug">
            {item.name}
          </span>
          {priceIsUnresolved ? null : (
            <PriceDisplay
              price={basePrice}
              salePrice={isOnSale ? salePrice : undefined}
              size="sm"
            />
          )}
        </span>
      </Link>
    </div>
  );
}

interface RecommendationSectionProps {
  title: string;
  items: RecommendationItem[];
  className?: string;
}

/** Recommendation strip on the product page (upsells / related). */
export function RecommendationSection({ title, items, className }: RecommendationSectionProps) {
  if (items.length === 0) return null;

  return (
    <section className={cn('border-t pt-10', className)}>
      <h2 className="mb-6 text-2xl">{title}</h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {items.slice(0, 4).map((item) => (
          <RecommendationCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}

interface CartRecommendationSectionProps {
  title: string;
  items: RecommendationItem[];
  className?: string;
}

/** Cross-sell strip on the cart page ("you might also need"). */
export function CartRecommendationSection({
  title,
  items,
  className,
}: CartRecommendationSectionProps) {
  if (items.length === 0) return null;

  return (
    <section className={cn('border-t pt-10', className)}>
      <h2 className="mb-6 text-2xl">{title}</h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
        {items.slice(0, 4).map((item) => (
          <RecommendationCard key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}
