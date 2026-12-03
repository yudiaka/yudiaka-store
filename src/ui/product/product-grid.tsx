'use client';

import type { Product } from 'brainerce';
import { Link } from '@/core/lib/navigation';
import { useTranslations } from '@/core/lib/translations';
import { ProductCard } from '@/ui/product/product-card';
import { cn } from '@/core/lib/utils';
import { IconSparkle } from '@/ui/shared/icons';

interface ProductGridProps {
  products: Product[];
  className?: string;
  /**
   * True when the shopper has a search or any filter applied. Only then does an
   * empty grid tell them to clear the filters; an empty category or shelf with
   * nothing applied gets the plain "no products yet" message, because there is
   * no filter to clear.
   */
  filtered?: boolean;
}

export function ProductGrid({ products, className, filtered = false }: ProductGridProps) {
  const t = useTranslations('products');
  const tc = useTranslations('common');

  // Designed empty state — never a bare sentence in blank space.
  if (products.length === 0) {
    return (
      <div className="card mx-auto flex max-w-md flex-col items-center gap-3 px-8 py-14 text-center">
        <span className="bg-secondary text-primary flex h-14 w-14 items-center justify-center rounded-full">
          <IconSparkle size={28} />
        </span>
        <p className="font-display text-foreground text-xl">
          {filtered ? t('emptyTitle') : t('emptyPlainTitle')}
        </p>
        <p className="text-muted-foreground text-sm">
          {filtered ? t('emptyBody') : t('emptyPlainBody')}
        </p>
        <Link href="/products" className="btn-soft btn-sm mt-2">
          {tc('viewAll')}
        </Link>
      </div>
    );
  }

  return (
    <div className={cn('grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4 lg:gap-6', className)}>
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}
