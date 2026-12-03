'use client';

import type { DiscountBanner } from 'brainerce';
import { IconTag } from '@/ui/shared/icons';

/** Store-wide discount banner strip shown at the very top of the homepage. */
export function DiscountBannerStrip({ banners }: { banners: DiscountBanner[] }) {
  if (banners.length === 0) return null;

  return (
    <div role="region" aria-label="Promotions" className="border-b bg-secondary">
      <ul className="container-page flex flex-wrap items-center justify-center gap-x-8 gap-y-1 py-2.5">
        {banners.map((banner) => (
          <li
            key={banner.ruleId}
            className="inline-flex items-center gap-2 text-[13px] font-semibold whitespace-pre-line text-foreground"
          >
            <span aria-hidden="true" className="text-primary">
              <IconTag size={16} />
            </span>
            {banner.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
