'use client';

/**
 * Saved items (wishlist) for the current shopper: a guest's list in the browser,
 * a signed-in customer's on the server. See `core/providers/wishlist-provider.tsx`
 * for the rules (render `status`, never `keys.length === 0`; writes never throw).
 *
 * Re-exported here so `ui/` imports it from `@/core/hooks/*` like every other hook.
 */
export { useWishlist } from '@/core/providers/wishlist-provider';
export type {
  UseWishlistResult,
  WishlistStatus,
  WishlistWriteResult,
} from '@/core/providers/wishlist-provider';
