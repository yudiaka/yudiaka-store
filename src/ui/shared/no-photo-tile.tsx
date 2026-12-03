/**
 * Deliberate no-photo state for any image well in the pack.
 *
 * A brand-new store is seeded with names and prices only, so every product
 * opens without a photo. Leaving the well as a bare `bg-secondary` square
 * makes the grid look broken; this fills it with the same atmosphere the rest
 * of the design uses (sand / forest washes, display serif) so the state reads
 * as designed. The first uploaded image replaces it automatically.
 *
 * Fills its `relative` parent like a `fill` image would. Always decorative:
 * every caller already names the product accessibly beside the well (card
 * heading, cart line, page title), so the tile is `aria-hidden`.
 */
import { cn } from '@/core/lib/utils';

/** First user-perceived character of the name, safe for surrogate pairs. */
function initialOf(name: string): string {
  return Array.from(name.trim())[0] ?? '';
}

const INITIAL_SIZE = {
  sm: 'text-lg',
  md: 'text-4xl sm:text-5xl',
  lg: 'text-6xl sm:text-7xl',
} as const;

export function NoPhotoTile({
  name,
  tone = 'sand',
  size = 'md',
  showName = false,
  className,
}: {
  name: string;
  /** `sand` on light wells, `forest` for the hero's lead card. */
  tone?: 'sand' | 'forest';
  size?: 'sm' | 'md' | 'lg';
  /** Print the full name under the initial (hero / category tiles). */
  showName?: boolean;
  className?: string;
}) {
  const forest = tone === 'forest';
  return (
    <span
      aria-hidden="true"
      className={cn(
        'absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-hidden p-4 text-center',
        forest ? 'wash-forest text-primary-foreground' : 'wash-sand text-primary',
        className
      )}
    >
      <span
        className={cn(
          'font-display select-none leading-none',
          INITIAL_SIZE[size],
          forest ? 'text-primary-foreground/70' : 'text-primary/45'
        )}
      >
        {initialOf(name)}
      </span>
      {showName && (
        <span
          className={cn(
            'line-clamp-2 max-w-full text-sm font-semibold leading-snug',
            forest ? 'text-primary-foreground/85' : 'text-foreground/80'
          )}
        >
          {name}
        </span>
      )}
    </span>
  );
}
