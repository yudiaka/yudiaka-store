'use client';

import type { Product } from 'brainerce';
import { Link } from '@/core/lib/navigation';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import { useTranslations } from '@/core/lib/translations';
import { NoPhotoTile } from '@/ui/shared/no-photo-tile';

/**
 * Homepage hero: gold eyebrow, serif headline, two pill CTAs, and the newest
 * photographed product framed on the opposite side. When the merchant uploads
 * `home-hero` banners in the dashboard, the page shows those instead.
 */
export function HeroSection({
  products = [],
}: {
  storeName?: string | null;
  products?: Product[];
}) {
  const t = useTranslations('home');
  const tj = useTranslations('judaica');

  const heroProduct = products.find((p) => p.images?.[0]?.url) ?? products[0];
  const heroImage = heroProduct?.images?.[0]?.url;

  return (
    <section>
      <div className="container-narrow grid items-center gap-12 pb-16 pt-14 lg:grid-cols-2 lg:pb-20 lg:pt-[4.5rem]">
        <div className="reveal flex flex-col gap-5">
          <span className="text-[0.95rem] font-bold text-gold-ink">{t('heroEyebrow')}</span>
          <h1 className="text-[clamp(2.5rem,5.5vw,3.5rem)] font-black leading-[1.1] text-primary">
            {t('heroTitle')}
          </h1>
          <p className="max-w-[33rem] text-xl leading-relaxed text-foreground/85">{t('heroLead')}</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/products" className="btn-gold btn-lg">
              {tj('shopNow')}
            </Link>
            <a href="#about" className="btn-gold-outline btn-lg">
              {t('heroCtaSecondary')}
            </a>
          </div>
        </div>

        {heroProduct && (
          <Link
            href={`/products/${heroProduct.slug || heroProduct.id}`}
            className="reveal reveal-delay-1 group relative block aspect-[978/890] w-full overflow-hidden rounded-[1.25rem] shadow-[0_14px_34px_rgba(14,23,53,0.18)]"
          >
            {heroImage ? (
              <Image
                src={heroImage}
                alt={heroProduct.images?.[0]?.alt || heroProduct.name}
                fill
                priority
                sizes="(max-width: 1024px) 90vw, 560px"
                className="img-zoom object-cover"
              />
            ) : (
              <NoPhotoTile name={heroProduct.name} size="lg" />
            )}
            <span className="sr-only">{heroProduct.name}</span>
          </Link>
        )}
      </div>
    </section>
  );
}
