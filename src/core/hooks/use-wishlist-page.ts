'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Product, WishlistKey } from 'brainerce';
import { getProductPriceInfo } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { canPurchaseProduct } from '@/core/lib/kit';
import { toAddToCartError } from '@/core/lib/add-to-cart-error';
import { trackAddToCart } from '@/core/lib/tracking';
import { useCart, useRegion, useStoreInfo } from '@/core/providers/store-provider';
import { useWishlist } from '@/core/providers/wishlist-provider';

/** What "add all to cart" did: lines added, and items left out (sold out, need an option, or the cart is full). */
export interface WishlistAddAllResult {
  added: number;
  skipped: number;
}

export interface UseWishlistPageResult {
  /**
   * `loading`: no answer yet (draw a skeleton) · `empty`: the list is loaded and has nothing
   * to show (the ONLY state that may say "nothing saved yet") · `ready` · `error`: the list or its
   * products could not be loaded, show a message and `retry`. An `error` must never look like an
   * empty list.
   */
  status: 'loading' | 'empty' | 'ready' | 'error';
  /** The saved products, newest first, live price and stock. A product saved twice (two variants) appears once. */
  products: Product[];
  /** True for a signed-in customer (the list is on their account), false for a guest (it lives in this browser only). */
  isMember: boolean;
  /** Leave `status === 'error'`: loads the list and its products again. */
  retry: () => Promise<void>;
  /** Take a product off the list. Resolves `false` when it could not be removed (the heart is already put back). */
  removeProduct: (product: Product) => Promise<boolean>;
  /** Can this product be put in the cart straight from the list? (Not sold out, and no option to choose.) */
  canAddToCart: (product: Product) => boolean;
  /** Put every available saved product in the cart, one unit each. Never throws. */
  addAllToCart: () => Promise<WishlistAddAllResult>;
  /** True while `addAllToCart` is running. Disable its button while it is. */
  addingAll: boolean;
  /** The outcome of the last `addAllToCart`, or null. Say it aloud (aria-live), then `dismissAddAllResult`. */
  addAllResult: WishlistAddAllResult | null;
  dismissAddAllResult: () => void;
}

/** The first saved entry for a product (its variant, when it was saved as one). */
function entryFor(keys: WishlistKey[], productId: string): WishlistKey | undefined {
  return keys.find((k) => k.productId === productId);
}

/**
 * Wishlist-page behavior: the shared list (from WishlistProvider) plus the live products
 * it points at. Pure data/behavior, rendering lives in `ui/wishlist/wishlist-view.tsx`.
 *
 * The list holds ids only, so the products are read from the catalog (`client.wishlist.resolve`),
 * which keeps price, stock and translation current and drops what the store no longer sells.
 * Guests and signed-in customers take the same path.
 */
export function useWishlistPage(): UseWishlistPageResult {
  const wishlist = useWishlist();
  const { prune } = wishlist;
  const { add } = useCart();
  const { regionId } = useRegion();
  const { storeInfo } = useStoreInfo();

  // Products by id for the products already read, and the ids already ASKED for. An id the
  // catalog did not return stays in `settled` so a deleted product is not requested again.
  const [productsById, setProductsById] = useState<Map<string, Product>>(() => new Map());
  const [settled, setSettled] = useState<Set<string>>(() => new Set());
  const [resolveError, setResolveError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const requestRef = useRef(0);

  const productIds = useMemo(() => {
    const seen = new Set<string>();
    for (const key of wishlist.keys) seen.add(key.productId);
    return [...seen];
  }, [wishlist.keys]);

  // Prices are region-specific: a region switch invalidates everything read so far.
  const regionRef = useRef(regionId);
  useEffect(() => {
    if (regionRef.current === regionId) return;
    regionRef.current = regionId;
    setProductsById(new Map());
    setSettled(new Set());
  }, [regionId]);

  const missing = useMemo(() => productIds.filter((id) => !settled.has(id)), [productIds, settled]);

  // A different session (logout, another login) has a different list: what was read for the old
  // one says nothing about it, so start over.
  const { sessionKey } = wishlist;
  const sessionRef = useRef(sessionKey);
  useEffect(() => {
    if (sessionRef.current === sessionKey) return;
    sessionRef.current = sessionKey;
    setProductsById(new Map());
    setSettled(new Set());
    setResolveError(false);
  }, [sessionKey]);

  useEffect(() => {
    // Every run of this effect bumps the counter FIRST, including the runs that return below:
    // a read started under an earlier session or an earlier list must never apply its answer
    // (above all `prune`, which edits a list) once anything it was started for has changed.
    const request = ++requestRef.current;
    if (wishlist.status !== 'ready' || missing.length === 0) return;
    const wanted: WishlistKey[] = missing.map((productId) => ({ productId }));
    setResolveError(false);
    getClient()
      .wishlist.resolve(wanted, regionId ? { regionId } : undefined)
      .then((resolved) => {
        if (request !== requestRef.current) return;
        // The catalog answered. (A failed or partial read throws and lands in the catch below,
        // where nothing is ever forgotten.) Products it did not return are gone for this
        // shopper: drop them from the list so the header count and this grid agree. A guest's
        // browser list is cleaned; a signed-in customer's is only hidden, never deleted.
        const returned = new Set(resolved.map((product) => product.id));
        const gone = missing.filter((id) => !returned.has(id));
        if (gone.length > 0) prune(gone);
        setProductsById((prev) => {
          const next = new Map(prev);
          for (const product of resolved) next.set(product.id, product);
          return next;
        });
        setSettled((prev) => new Set([...prev, ...missing]));
      })
      .catch((error) => {
        if (request !== requestRef.current) return;
        console.error('Failed to load the saved products:', error);
        setResolveError(true);
      });
    // `attempt` re-runs this after a failed read, when `retry()` is called.
  }, [wishlist.status, missing, regionId, attempt, prune, sessionKey]);

  const products = useMemo(
    () =>
      productIds.flatMap((id) => {
        const product = productsById.get(id);
        return product ? [product] : [];
      }),
    [productIds, productsById]
  );

  let status: UseWishlistPageResult['status'];
  if (wishlist.status === 'error') status = 'error';
  else if (wishlist.status === 'loading') status = 'loading';
  else if (productIds.length === 0) status = 'empty';
  else if (products.length > 0) status = 'ready';
  else if (resolveError) status = 'error';
  else if (missing.length > 0) status = 'loading';
  // Keys exist, the catalog answered, and nothing came back to show. A successful read prunes
  // what it did not return, so this is not reached in practice. If it is (the prune did not
  // apply), it must NOT read as "nothing saved": say it could not be shown, with a retry.
  else status = 'error';

  const { retry: retryList, remove } = wishlist;
  const listStatus = wishlist.status;
  const retry = useCallback(async () => {
    setResolveError(false);
    // Ask the catalog again for everything the list holds.
    setSettled(new Set());
    if (listStatus === 'error') await retryList();
    setAttempt((n) => n + 1);
  }, [listStatus, retryList]);

  const removeProduct = useCallback(
    async (product: Product) => (await remove({ productId: product.id })).ok,
    [remove]
  );

  const canAddToCart = useCallback(
    (product: Product): boolean => {
      const entry = entryFor(wishlist.keys, product.id);
      if (entry?.variantId) {
        const variant = product.variants?.find((v) => v.id === entry.variantId);
        return !!variant && variant.inventory?.canPurchase !== false;
      }
      // A variable product saved as a whole needs an option picked first.
      if (product.type === 'VARIABLE') return false;
      return canPurchaseProduct(product);
    },
    [wishlist.keys]
  );

  const [addingAll, setAddingAll] = useState(false);
  const [addAllResult, setAddAllResult] = useState<WishlistAddAllResult | null>(null);
  const addingRef = useRef(false);

  const addAllToCart = useCallback(async (): Promise<WishlistAddAllResult> => {
    if (addingRef.current) return { added: 0, skipped: 0 };
    addingRef.current = true;
    setAddingAll(true);
    setAddAllResult(null);
    let added = 0;
    let skipped = 0;
    let cartFull = false;
    try {
      for (const product of products) {
        if (cartFull || !canAddToCart(product)) {
          skipped += 1;
          continue;
        }
        // `canAddToCart` above already left out a variable product saved without a variant:
        // it needs an option picked, and picking one for the shopper would be a guess. It is
        // counted in `skipped`.
        const entry = entryFor(wishlist.keys, product.id);
        const variantId = entry?.variantId ?? undefined;
        // One after the other: the cart store queues each write, and a rejected line (cart
        // full, sold out since the page loaded) has to be counted, not lost.
        const result = await add({
          productId: product.id,
          ...(variantId ? { variantId } : {}),
          quantity: 1,
        });
        if (result.ok) {
          added += 1;
          const variant = variantId ? product.variants?.find((v) => v.id === variantId) : null;
          trackAddToCart(
            product,
            variant,
            1,
            getProductPriceInfo(product).price,
            storeInfo?.currency
          );
        } else {
          skipped += 1;
          if (toAddToCartError(result.error) === 'CART_FULL') cartFull = true;
        }
      }
    } finally {
      addingRef.current = false;
      setAddingAll(false);
    }
    const outcome = { added, skipped };
    setAddAllResult(outcome);
    return outcome;
  }, [products, canAddToCart, wishlist.keys, add, storeInfo?.currency]);

  const dismissAddAllResult = useCallback(() => setAddAllResult(null), []);

  return {
    status,
    products,
    isMember: wishlist.isMember,
    retry,
    removeProduct,
    canAddToCart,
    addAllToCart,
    addingAll,
    addAllResult,
    dismissAddAllResult,
  };
}
