/**
 * Homepage hero pictures, driven by the merchant's dashboard.
 *
 * The merchant adds, removes and drags images into order under Sell → Content → Banners
 * (content type BANNERS, key `home-hero`). `data.items` arrives in that order, so this renders it
 * as-is. Renders NOTHING when the entry is missing, a draft or empty, and the page then keeps the
 * stock `HeroSection`: the storefront never depends on the merchant having set this up.
 *
 * Kept light on purpose: no carousel library, no client JavaScript. The slides are a CSS
 * scroll-snap row (swipe on touch, scroll or arrow keys elsewhere; RTL works because it is
 * ordinary flow). The first image is `priority`, every other one is lazy, and a mobile crop is a
 * second image that only the small-screen breakpoint shows.
 *
 * The shapes below are structural on purpose: `client.content.banners` and its types exist from
 * SDK 3.27, and a scaffold may resolve an older SDK. Once the floor in versions.ts is >= 3.27,
 * `Content<'BANNERS'>` from 'brainerce' can replace them.
 */
import { SmartLink } from '@/core/lib/navigation';
import { CdnImage } from '@/ui/shared/cdn-image';

export interface HeroBannerImage {
  src: string;
  alt: string;
}

export interface HeroBannerItem {
  image: HeroBannerImage;
  /** A tighter crop for small screens. Falls back to `image`. */
  mobileImage?: HeroBannerImage;
  title?: string;
  subtitle?: string;
  ctaLabel?: string;
  /** A path ('/collections/new'), an https URL, mailto: or tel:. Render it with SmartLink. */
  ctaUrl?: string;
}

export interface HeroBannersBlock {
  data: { items: HeroBannerItem[] };
}

/** Any entry with at least one image. Callers use it to decide whether to drop the stock hero. */
export function hasHeroBanners(block: HeroBannersBlock | null | undefined): boolean {
  return (block?.data?.items?.length ?? 0) > 0;
}

export function HeroBanners({ block }: { block: HeroBannersBlock | null }) {
  const items = block?.data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <section>
      <ul className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item, index) => {
          const first = index === 0;
          const hasText = !!(item.title || item.subtitle || (item.ctaLabel && item.ctaUrl));
          return (
            <li
              key={`${index}-${item.image.src}`}
              className={`relative w-full shrink-0 snap-center sm:aspect-[21/9] ${
                item.mobileImage ? 'aspect-[4/5]' : 'aspect-[16/10]'
              }`}
            >
              <CdnImage
                src={item.image.src}
                alt={item.image.alt}
                fill
                sizes="100vw"
                priority={first}
                className={`object-cover ${item.mobileImage ? 'hidden sm:block' : ''}`}
              />
              {item.mobileImage ? (
                <CdnImage
                  src={item.mobileImage.src}
                  alt={item.mobileImage.alt || item.image.alt}
                  fill
                  sizes="100vw"
                  className="object-cover sm:hidden"
                />
              ) : null}
              {hasText ? (
                <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/60 via-black/10 to-transparent">
                  <div className="mx-auto w-full max-w-7xl px-4 pb-6 text-white sm:px-6 sm:pb-10 lg:px-8">
                    {item.title ? (
                      <h2 className="text-2xl font-bold ltr:tracking-tight sm:text-4xl">
                        {item.title}
                      </h2>
                    ) : null}
                    {item.subtitle ? (
                      <p className="mt-2 max-w-2xl text-sm text-white/90 sm:text-lg">
                        {item.subtitle}
                      </p>
                    ) : null}
                    {item.ctaLabel && item.ctaUrl ? (
                      <SmartLink
                        href={item.ctaUrl}
                        className="mt-4 inline-flex rounded bg-white px-5 py-2.5 text-sm font-medium text-black"
                      >
                        {item.ctaLabel}
                      </SmartLink>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
