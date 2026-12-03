'use client';

import { useEffect, useRef, useState } from 'react';
import type { Product } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { HOME_FEATURED_LIMIT } from '@/core/lib/listing-query';
import { useHomeSeed } from '@/core/providers/listing-seed';
import { useRegion } from '@/core/providers/store-provider';

export interface UseHomeDataResult {
  /** Newest products for the featured grid (max 8). */
  products: Product[];
  /** True while the initial fetch is in flight. */
  loading: boolean;
}

/**
 * Homepage data: the featured product grid.
 *
 * The server fetches the first render's products (`app/page.tsx` wraps the page
 * in `<ListingSeedProvider home={...}>`), so the initial HTML carries real
 * products. This hook then starts from that seed and only fetches when the seed
 * does not apply, which is when the shopper's region differs from the one the
 * server priced in, or when no seed was provided.
 *
 * Discount banners are deliberately NOT fetched here. They render below the
 * header on every page, so the root layout fetches them server-side and hands
 * them to `<DiscountBannerStrip>`. Fetching them again on the home page would
 * be a duplicate request and a second, later-arriving copy of the same strip.
 *
 * Pure data/behavior — rendering lives in `ui/home/`.
 */
export function useHomeData(): UseHomeDataResult {
  const seed = useHomeSeed();
  const [products, setProducts] = useState<Product[]>(seed?.products ?? []);
  const [loading, setLoading] = useState(!seed);
  // ⛔ Every product read carries the region, or the featured grid quotes the
  // default region's currency to a shopper the product page then prices
  // differently. `undefined` on a store with no regions, and the SDK omits
  // the param, so a single-region store behaves exactly as before.
  const { regionId } = useRegion();

  // The region the seed was priced in, or null once it no longer applies. A ref
  // rather than a flag that is flipped on first use, so React's dev-only double
  // effect run cannot spend the seed and then fetch anyway.
  const seededRegion = useRef<{ id: string | undefined } | null>(
    seed ? { id: seed.regionId } : null
  );

  useEffect(() => {
    if (seededRegion.current && seededRegion.current.id === regionId) return;
    seededRegion.current = null;

    async function load() {
      try {
        setLoading(true);
        const client = getClient();
        const [productsRes] = await Promise.allSettled([
          client.getProducts({
            limit: HOME_FEATURED_LIMIT,
            sortBy: 'createdAt',
            sortOrder: 'desc',
            ...(regionId ? { regionId } : {}),
          }),
        ]);

        if (productsRes.status === 'fulfilled') {
          setProducts(productsRes.value.data);
        }
      } catch (err) {
        console.error('Failed to load home page data:', err);
      } finally {
        setLoading(false);
      }
    }

    load();
    // Re-runs when the shopper switches region, so the grid re-prices instead
    // of keeping the currency it was first rendered with.
  }, [regionId]);

  return { products, loading };
}
