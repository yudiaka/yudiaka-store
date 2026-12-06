'use client';

import type { Product } from 'brainerce';
import {
  Apple,
  Box,
  BookOpen,
  CircleDot,
  Flame,
  Gift,
  Layers,
  Package,
  Palette,
  ScrollText,
  Shirt,
  Sparkles,
  Spline,
  Tent,
  Wine,
  type LucideIcon,
} from 'lucide-react';
import { Link } from '@/core/lib/navigation';
import { useTranslations } from '@/core/lib/translations';
import { CdnImage as Image } from '@/ui/shared/cdn-image';
import { CATEGORY_GROUPS, categoryHref, type CatIcon } from '@/ui/layout/judaica-nav';

const ICONS: Record<CatIcon, LucideIcon> = {
  scroll: ScrollText,
  box: Box,
  wine: Wine,
  package: Package,
  book: BookOpen,
  sparkles: Sparkles,
  circle: CircleDot,
  shirt: Shirt,
  spline: Spline,
  flame: Flame,
  apple: Apple,
  tent: Tent,
  gift: Gift,
  layers: Layers,
  palette: Palette,
};

/**
 * Two feature cards (parchment / concrete), then the full "shop by category"
 * grid: navy tiles with gold line icons, grouped like the store's taxonomy.
 * Every tile links to a real category page.
 */
export function CategoryTiles({ products = [] }: { products?: Product[] }) {
  const t = useTranslations('judaica');

  const inCategory = (slug: string) =>
    products.find(
      (p) =>
        p.images?.[0]?.url &&
        (p.categories ?? []).some((c) => (c as { slug?: string }).slug === slug)
    );

  const features = [
    { slug: 'parchment', title: t('parchmentTitle'), desc: t('parchmentDesc') },
    { slug: 'concrete', title: t('concreteTitle'), desc: t('concreteDesc') },
  ];

  return (
    <>
      <section className="container-narrow grid gap-6 pb-6 pt-16 md:grid-cols-2 lg:pt-[4.5rem]">
        {features.map((f) => {
          const photo = inCategory(f.slug);
          const src = photo?.images?.[0]?.url;
          return (
            <Link
              key={f.slug}
              href={categoryHref(f.slug)}
              className="card-hover group flex flex-col overflow-hidden rounded-[1.25rem] border bg-card-surface"
            >
              <div className="relative flex h-64 items-center justify-center bg-secondary">
                {src ? (
                  <Image
                    src={src}
                    alt={photo?.images?.[0]?.alt || photo?.name || f.title}
                    fill
                    sizes="(max-width: 768px) 90vw, 560px"
                    className="img-zoom object-cover"
                  />
                ) : (
                  <span className="text-primary/30">
                    {f.slug === 'parchment' ? (
                      <ScrollText size={88} strokeWidth={1.25} aria-hidden="true" />
                    ) : (
                      <Box size={88} strokeWidth={1.25} aria-hidden="true" />
                    )}
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-2 p-6">
                <h2 className="text-[2rem] font-bold text-primary">{f.title}</h2>
                <p className="text-[1.0625rem] leading-relaxed text-foreground/85">{f.desc}</p>
                <span className="font-bold text-gold-ink">{t('allProducts')} ←</span>
              </div>
            </Link>
          );
        })}
      </section>

      <section
        id="categories"
        aria-labelledby="shop-by-cat"
        className="container-narrow flex flex-col gap-7 pb-2 pt-12"
      >
        <h2 id="shop-by-cat" className="text-[2.5rem] font-bold text-primary">
          {t('shopByCategory')}
        </h2>
        {CATEGORY_GROUPS.map((group) => (
          <div key={group.slug} className="flex flex-col gap-3.5">
            <h3 className="font-sans text-xl font-bold text-gold-ink">{t(group.titleKey)}</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
              {group.items.map((item) => {
                const Icon = ICONS[item.icon];
                return (
                  <Link
                    key={item.slug}
                    href={categoryHref(item.slug)}
                    className="flex min-h-[9.5rem] flex-col items-center justify-center gap-2.5 rounded-2xl border border-gold p-4 text-center transition-transform hover:-translate-y-1"
                    style={{
                      background:
                        'radial-gradient(90% 100% at 50% 10%, #22336F 0%, #14204A 65%, #0E1735 100%)',
                    }}
                  >
                    <Icon size={52} strokeWidth={1.25} className="text-gold" aria-hidden="true" />
                    <span className="text-[1.0625rem] font-bold text-primary-foreground">
                      {t(item.labelKey)}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </>
  );
}
