'use client';

import type { Product } from 'brainerce';
import { Link } from '@/core/lib/navigation';
import { useTranslations } from '@/core/lib/translations';
import { ProductGrid } from '@/ui/product/product-grid';
import { IconArrowEnd } from '@/ui/shared/icons';

/** Homepage featured-products grid with a section header + view-all link. */
export function FeaturedProductsSection({ products }: { products: Product[] }) {
  const t = useTranslations('home');
  const tc = useTranslations('common');

  return (
    <section id="products" className="pb-[4.5rem] pt-14">
      <div className="container-narrow">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-[2.5rem] font-bold text-primary">{t('featuredProducts')}</h2>
          <Link
            href="/products"
            className="btn-gold-outline btn-md"
          >
            {tc('viewAll')}
            <IconArrowEnd size={16} className="rtl-flip" />
          </Link>
        </div>

        <ProductGrid products={products.slice(0, 8)} />
      </div>
    </section>
  );
}
