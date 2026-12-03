'use client';

/**
 * Wishlist toggle: the heart that saves a product for later.
 *
 *   - `variant="icon"` (default): a frosted round heart for the top end corner of a card.
 *   - `variant="square"`: a round outlined heart, as tall as the add-to-cart button beside
 *     it on the product page.
 *
 * State and writes come from `useWishlist()`: the heart fills the moment it is tapped and
 * returns by itself when the save fails. Feedback is the filled forest-green heart plus a
 * polite live region (no toast); a refusal is printed under the heart and announced as an
 * alert. It is ALWAYS visible (touch screens have no hover) and, on a card, a sibling of
 * the aria-hidden image link, stacked above the card-covering name link with `z-10`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Product } from 'brainerce';
import { useWishlist } from '@/core/hooks/use-wishlist';
import { useTranslations } from '@/core/lib/translations';
import { cn } from '@/core/lib/utils';
import { IconHeart } from '@/ui/shared/icons';

interface WishlistButtonProps {
  productId: string;
  /** Leave unset to save the product as a whole (what a card and the product page do). */
  variantId?: string | null;
  /** Only used to describe the item to the marketing tags (name and price). */
  product?: Product;
  variant?: 'icon' | 'square';
  /** Position it from the parent: `absolute end-3 top-3 z-10`. */
  className?: string;
}

type Feedback = { kind: 'status' | 'alert'; text: string };

export function WishlistButton({
  productId,
  variantId,
  product,
  variant = 'icon',
  className,
}: WishlistButtonProps) {
  const t = useTranslations('wishlist');
  const { status, isSaved, toggle } = useWishlist();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const key = { productId, variantId: variantId ?? null };
  const saved = isSaved(key);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const say = useCallback((next: Feedback) => {
    setFeedback(next);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setFeedback(null), 4000);
  }, []);

  async function handleClick(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const wasSaved = saved;
    const result = await toggle(key, { product });
    // A newer tap on the same heart (or a session change) owns what it shows now: say nothing
    // about this older one.
    if (!result.ok && result.superseded) return;
    if (result.ok) {
      say({ kind: 'status', text: wasSaved ? t('removedAnnouncement') : t('savedAnnouncement') });
    } else if (result.reason === 'full') {
      say({ kind: 'alert', text: t('listFull') });
    } else if (status === 'error') {
      say({ kind: 'alert', text: t('notReady') });
    } else {
      say({ kind: 'alert', text: wasSaved ? t('removeFailed') : t('saveFailed') });
    }
  }

  // One label for both states: `aria-pressed` carries saved or not, and a label that also
  // flipped would be announced twice. The product name tells the hearts of a grid apart.
  const label = product ? `${t('save')}: ${product.name}` : t('save');

  return (
    <span className={cn('relative inline-flex', className)}>
      <button
        type="button"
        onClick={handleClick}
        aria-pressed={saved}
        aria-label={label}
        aria-busy={status === 'loading'}
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full transition-[color,background-color,transform] motion-safe:active:scale-90',
          variant === 'square'
            ? 'h-12 w-12 border border-foreground/20 bg-transparent hover:bg-secondary'
            : 'h-10 w-10 bg-background/90 shadow-sm backdrop-blur hover:bg-background',
          saved ? 'text-primary' : 'text-foreground/70 hover:text-foreground'
        )}
      >
        <IconHeart filled={saved} size={20} />
      </button>

      {/* Polite confirmation for screen readers. The filled heart is the visual one. */}
      <span role="status" aria-live="polite" className="sr-only">
        {feedback?.kind === 'status' ? feedback.text : ''}
      </span>
      {/* A refusal is shown, not only announced: a heart that quietly flips back is easy to miss. */}
      {feedback?.kind === 'alert' && (
        <span
          role="alert"
          className="absolute end-0 top-full z-20 mt-2 w-max max-w-[12rem] rounded-xl bg-destructive px-3 py-1.5 text-xs text-destructive-foreground shadow-lg"
        >
          {feedback.text}
        </span>
      )}
    </span>
  );
}
