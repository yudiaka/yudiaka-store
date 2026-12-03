'use client';

import { useStoreInfo } from '@/core/providers/store-provider';
import { useHomeData } from '@/core/hooks/use-home-data';
import { LoadingSpinner } from '@/ui/shared/loading-spinner';
import { Reveal } from '@/ui/shared/reveal';
import { HeroSection } from './hero-section';
import { BenefitsBand } from './benefits-band';
import { FeaturedProductsSection } from './featured-products-section';
import { CategoryTiles } from './category-tiles';
import { EditorialBand } from './editorial-band';

/**
 * Homepage, in the order of the merchant's design:
 * hero → trust band → parchment/concrete cards + shop-by-category grid →
 * featured products → our story. (Newsletter signup lives in the footer.)
 */
export function HomeClient({ hasHeroBanners = false }: { hasHeroBanners?: boolean }) {
  const { storeInfo, loading: storeLoading } = useStoreInfo();
  const { products, loading } = useHomeData();

  if (storeLoading || loading) {
    return <LoadingSpinner size="lg" className="min-h-[70vh]" />;
  }

  return (
    <div className="overflow-x-clip">
      {hasHeroBanners ? null : <HeroSection storeName={storeInfo?.name} products={products} />}
      <BenefitsBand />
      <Reveal>
        <CategoryTiles products={products} />
      </Reveal>
      <Reveal>
        <FeaturedProductsSection products={products} />
      </Reveal>
      <Reveal>
        <EditorialBand />
      </Reveal>
    </div>
  );
}
