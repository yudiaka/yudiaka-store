'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Product, WishlistKey } from 'brainerce';
import { getProductPriceInfo } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { getErrorCode } from '@/core/lib/add-to-cart-error';
import { trackAddToWishlist } from '@/core/lib/tracking';

/**
 * Saved items ("wishlist"), for guests and signed-in customers.
 *
 * ⛔ The rules that follow from how it is built, for every component and hook:
 *   1. Change the list with `toggle` / `add` / `remove` from `useWishlist()`. They
 *      show the change at once and roll it back, for that one item only, when the
 *      write fails. NEVER call `client.wishlist.*` from `ui/`.
 *   2. Render `status`, not `keys.length === 0`. `loading` is "no answer yet",
 *      `ready` is "this is the list", `error` is "could not load it" (offer
 *      `retry`). An `error` must never look like an empty list, and while it
 *      lasts `count` is 0 and `isSaved` is false, so show no number at all.
 *   3. Writes never throw. Each one resolves with `{ ok, ... }` and a refusal
 *      carries `reason`: `'full'` (the list is at its limit) or `'failed'`.
 *
 * Where the list lives: a GUEST's list is in the browser (`client.wishlist.local`,
 * `localStorage`), a SIGNED-IN customer's is on the server (`client.wishlist`).
 * The guest list is merged into the account on login (`AuthContext.login()` in
 * `store-provider.tsx`) and, as a safety net, here whenever a signed-in shopper is
 * found with a guest list still in the browser (an OAuth redirect lands with the
 * cookie already set, and a merge can fail).
 *
 * Who is signed in comes from the `authKey` the store provider hands down, the SAME
 * key the cart uses: it starts from the `brainerce_logged_in` cookie (so there is no
 * guest-to-member flip on every page load of every signed-in shopper), becomes null
 * on logout or on a definite "no session", and changes on every login.
 */

export type WishlistStatus = 'loading' | 'ready' | 'error';

export type WishlistWriteResult =
  | { ok: true }
  /**
   * `full`: the list is at its limit (100 saved items in the browser, 200 on an
   * account). `failed`: anything else. The list is already rolled back.
   *
   * `superseded`: the shopper changed the same item again (or the session changed) after this
   * write was made, so the list shows THEIR LATEST choice and this failure was not applied to
   * it. The write really did fail, but there is nothing to roll back and nothing to tell the
   * shopper: show no message for it.
   */
  | { ok: false; reason: 'full' | 'failed'; error: Error; superseded?: boolean };

export interface UseWishlistResult {
  /** `loading`: no answer yet · `ready` · `error`: the list could not be loaded, call `retry()`. */
  status: WishlistStatus;
  /** The saved items, newest first. Empty while `loading` and on `error`. Render `status`, not this. */
  keys: WishlistKey[];
  /**
   * How many DIFFERENT products are saved (a product saved whole plus one of its variants counts
   * once, so the number always matches the cards on the page). The header badge number. Hide the
   * badge unless `status === 'ready'`.
   */
  count: number;
  /**
   * Is this saved? A key with a `variantId` matches that exact variant. A key with
   * only a `productId` matches the product however it was saved, which is what a
   * product card's heart asks.
   */
  isSaved: (key: WishlistKey) => boolean;
  /**
   * Save the item if it is not saved, remove it if it is. Pass `product` when you have it:
   * it is only used to describe the item to the marketing tags.
   */
  toggle: (key: WishlistKey, options?: { product?: Product }) => Promise<WishlistWriteResult>;
  add: (key: WishlistKey, options?: { product?: Product }) => Promise<WishlistWriteResult>;
  /** Without a `variantId`, removes the product however it was saved. */
  remove: (key: WishlistKey) => Promise<WishlistWriteResult>;
  /** Leave `status === 'error'`: loads the list again. */
  retry: () => Promise<void>;
  /** True when the list belongs to a signed-in customer (it lives on the server), false for a guest. */
  isMember: boolean;
  /**
   * For the wishlist PAGE only (`useWishlistPage`): forget products the catalog no longer returns,
   * after a SUCCESSFUL read of them. A guest's list is also cleaned in the browser, so the badge
   * and the grid agree and dead items stop using the 100 item limit. A signed-in customer's list is
   * NEVER deleted from here (the server decides what it holds): the products are only hidden and
   * not counted until the next load. Never call it after a failed or partial read.
   */
  prune: (productIds: string[]) => void;
  /**
   * Which session the list belongs to: null for a guest, a new value after every login. For
   * code that starts an async read about the list (the wishlist page) and must discard its
   * answer when the session has changed meanwhile. Compare it, never display it.
   */
  sessionKey: string | null;
}

interface WishlistState {
  status: WishlistStatus;
  keys: WishlistKey[];
}

const EMPTY: WishlistKey[] = [];

const DEFAULT_VALUE: UseWishlistResult = {
  status: 'loading',
  keys: EMPTY,
  count: 0,
  isSaved: () => false,
  toggle: async () => ({ ok: false, reason: 'failed', error: new Error('No wishlist provider') }),
  add: async () => ({ ok: false, reason: 'failed', error: new Error('No wishlist provider') }),
  remove: async () => ({ ok: false, reason: 'failed', error: new Error('No wishlist provider') }),
  retry: async () => {},
  isMember: false,
  prune: () => {},
  sessionKey: null,
};

// A real value, not a throw: a component rendered during SSR or outside the provider
// reads an empty, still-loading list rather than crashing the tree.
const WishlistContext = createContext<UseWishlistResult>(DEFAULT_VALUE);

export function useWishlist(): UseWishlistResult {
  return useContext(WishlistContext);
}

function sameItem(a: WishlistKey, b: WishlistKey): boolean {
  return a.productId === b.productId && (a.variantId ?? null) === (b.variantId ?? null);
}

function normalizeKey(key: WishlistKey): WishlistKey {
  return { productId: key.productId, variantId: key.variantId ? key.variantId : null };
}

/** `front` first, then `rest`, without ever holding the same item twice. */
function mergeKeys(front: WishlistKey[], rest: WishlistKey[]): WishlistKey[] {
  const out: WishlistKey[] = [];
  for (const key of [...front, ...rest]) {
    if (!out.some((k) => sameItem(k, key))) out.push(key);
  }
  return out;
}

function itemId(key: WishlistKey): string {
  return `${key.productId}\u0000${key.variantId ?? ''}`;
}

function failure(error: unknown, superseded = false): WishlistWriteResult {
  const err = error instanceof Error ? error : new Error('The wishlist could not be changed.');
  return {
    ok: false,
    reason: getErrorCode(error) === 'WISHLIST_FULL' ? 'full' : 'failed',
    error: err,
    ...(superseded ? { superseded: true } : {}),
  };
}

export function WishlistProvider({
  authKey,
  currency,
  seedRef,
  children,
}: {
  /** The store provider's session key: null for a guest, anything else for a signed-in customer. */
  authKey: string | null;
  /** Store currency, for the marketing event only. */
  currency?: string;
  /**
   * The account list `login()` already read while merging the guest list (`syncOnLogin()` ends
   * with a read of it). It is valid for the one session key it names: the first load under that
   * key uses it instead of asking the server for the same list again. Anything else (mount, retry,
   * a failed merge, a different key) loads normally.
   */
  seedRef?: React.MutableRefObject<{ authKey: string; keys: WishlistKey[] } | null>;
  children: React.ReactNode;
}) {
  const isMember = authKey !== null;
  const authKeyRef = useRef(authKey);
  authKeyRef.current = authKey;
  const [state, setState] = useState<WishlistState>({ status: 'loading', keys: EMPTY });

  // Mirrors of the state, so a write that runs after an `await` decides on the CURRENT
  // list instead of the one its closure captured.
  const stateRef = useRef<WishlistState>(state);
  // Bumped on every (re)load, login and logout. A server answer or a rollback from an
  // earlier epoch belongs to a list that is gone and must not touch the current one.
  const epochRef = useRef(0);
  // Bumped ONLY when the session changes (login, logout, stale cookie, unmount). A write
  // queued under one session checks it before it touches the SDK, so a write queued for user
  // A can never land on user B. (A reload with `retry()` bumps `epochRef`, not this.)
  const sessionRef = useRef(0);
  // The add still on its way to the server, per item. A second add of the same item waits
  // for it and returns ITS result instead of claiming success for a save that may still fail.
  const inflightAddRef = useRef<Map<string, Promise<WishlistWriteResult>>>(new Map());
  // The newest server write made for each item, by a counter that only grows. EVERY add and
  // remove of an item takes the next number, and a write may roll the list back (or report a
  // failure) only while its own number is still the newest for that item. Without it an OLDER
  // write that fails late undoes what a NEWER write for the same item just showed, and the
  // heart stays wrong until a reload.
  const seqRef = useRef(0);
  const latestWriteRef = useRef<Map<string, number>>(new Map());
  const claimWrite = useCallback((key: WishlistKey): number => {
    const token = ++seqRef.current;
    latestWriteRef.current.set(itemId(key), token);
    return token;
  }, []);
  const isLatestWrite = useCallback(
    (key: WishlistKey, token: number): boolean => latestWriteRef.current.get(itemId(key)) === token,
    []
  );
  // Server writes run one after the other, so an add followed by a remove of the same
  // item reaches the server in the order the shopper did them.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const loadRef = useRef<Promise<boolean>>(Promise.resolve(false));
  const isMemberRef = useRef(isMember);
  isMemberRef.current = isMember;
  const currencyRef = useRef(currency);
  currencyRef.current = currency;

  const commit = useCallback((next: WishlistState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const load = useCallback((): Promise<boolean> => {
    const epoch = ++epochRef.current;
    const client = getClient();
    // The member's list is not known yet: show nothing rather than the guest list.
    commit({ status: 'loading', keys: EMPTY });

    const run = (async (): Promise<boolean> => {
      let keys: WishlistKey[];
      try {
        // The seed is taken ONCE, whether or not it is used: a later load (a retry, another
        // session) must ask the server.
        const seed =
          seedRef?.current && seedRef.current.authKey === authKeyRef.current ? seedRef.current : null;
        if (seed && seedRef) seedRef.current = null;
        if (!isMemberRef.current) {
          keys = client.wishlist.local.keys();
        } else if (seed && client.wishlist.local.keys().length === 0) {
          // `login()` just merged and read the account list: reuse it, no second read.
          // Not when the browser list is NOT empty: that is a heart tapped while the login was
          // finishing (it went to the browser list, after the seed was read). The merge path
          // below sends it to the account and reads the list again, so that tap is not lost.
          keys = seed.keys;
        } else if (client.wishlist.local.keys().length > 0) {
          // A guest list found next to a signed-in session: it joins the account first.
          try {
            keys = (await client.wishlist.syncOnLogin()).keys;
          } catch (mergeError) {
            // A failed merge keeps the guest list in the browser, so the next load (or
            // `retry()`) tries it again. The shopper still gets THEIR list now: only when
            // this read fails too is the wishlist an error.
            console.error('Failed to merge the guest wishlist:', mergeError);
            keys = await client.wishlist.keys();
          }
        } else {
          keys = await client.wishlist.keys();
        }
      } catch (error) {
        if (epoch !== epochRef.current) return false;
        console.error('Failed to load the wishlist:', error);
        commit({ status: 'error', keys: EMPTY });
        return false;
      }
      if (epoch !== epochRef.current) return false;
      commit({ status: 'ready', keys });
      return true;
    })();
    loadRef.current = run;
    return run;
  }, [commit, seedRef]);

  // (Re)load on mount and whenever the session changes: login, logout, stale cookie.
  useEffect(() => {
    void load();
    // The Map itself is never replaced, only emptied.
    const inflightAdds = inflightAddRef.current;
    return () => {
      // Invalidate whatever is in flight; the next effect run starts its own epoch.
      epochRef.current += 1;
      sessionRef.current += 1;
      inflightAdds.clear();
    };
  }, [authKey, load]);

  /** Wait for a usable list. `false` when it could not be loaded (the caller reports the failure). */
  const ensureReady = useCallback(async (): Promise<boolean> => {
    if (stateRef.current.status === 'ready') return true;
    if (stateRef.current.status === 'error') return load();
    return loadRef.current;
  }, [load]);

  const keysNow = useCallback(() => stateRef.current.keys, []);

  const add = useCallback(
    async (rawKey: WishlistKey, options?: { product?: Product }): Promise<WishlistWriteResult> => {
      const key = normalizeKey(rawKey);
      if (!(await ensureReady())) {
        return failure(new Error('The wishlist could not be loaded.'));
      }
      if (keysNow().some((k) => sameItem(k, key))) {
        // Already shown as saved. If that save is still on its way to the server, the real
        // answer is that one's: wait for it instead of saying "saved" for a write that may fail.
        return inflightAddRef.current.get(itemId(key)) ?? { ok: true };
      }
      const session = sessionRef.current;
      const client = getClient();

      const reportAdded = () => {
        const product = options?.product;
        trackAddToWishlist(
          key,
          product,
          product ? getProductPriceInfo(product).price : undefined,
          currencyRef.current
        );
      };

      if (!isMemberRef.current) {
        // The guest list is in the browser: synchronous, nothing to queue or roll back.
        // `local.add` leaves the list unchanged at its limit or when storage is blocked,
        // so the item being there afterwards is the only proof it was saved.
        const after = client.wishlist.local.add(key);
        if (!after.some((k) => sameItem(k, key))) {
          return {
            ok: false,
            // The browser list holds 100 items. Anything else is blocked or full storage.
            reason: after.length >= 100 ? 'full' : 'failed',
            error: new Error('The wishlist is full or storage is unavailable.'),
          };
        }
        commit({ status: 'ready', keys: after });
        reportAdded();
        return { ok: true };
      }

      // Signed in: show the heart filled now, ask the server in order, undo THIS item on failure.
      const token = claimWrite(key);
      commit({ status: 'ready', keys: [key, ...keysNow()] });
      const write = queueRef.current.then(async (): Promise<WishlistWriteResult> => {
        // The session changed while this waited in the queue (logout, another login): the
        // list this change was meant for is gone, so it must not reach the new one. It is
        // dropped and reported as failed; nothing is rolled back because the state is already new.
        if (session !== sessionRef.current) {
          return failure(new Error('The session changed before this change was saved.'), true);
        }
        try {
          await client.wishlist.add(key);
          if (session === sessionRef.current) reportAdded();
          return { ok: true };
        } catch (error) {
          console.error('Failed to save to the wishlist:', error);
          // Undo only while this is still the newest write for the item. A newer add or
          // remove of it owns what the list shows now, and undoing here would overwrite it.
          const live = session === sessionRef.current && isLatestWrite(key, token);
          if (live) {
            commit({ status: 'ready', keys: keysNow().filter((k) => !sameItem(k, key)) });
          }
          return failure(error, !live);
        }
      });
      const id = itemId(key);
      inflightAddRef.current.set(id, write);
      void write.finally(() => {
        if (inflightAddRef.current.get(id) === write) inflightAddRef.current.delete(id);
      });
      queueRef.current = write;
      return write;
    },
    [claimWrite, commit, ensureReady, isLatestWrite, keysNow]
  );

  const remove = useCallback(
    async (rawKey: WishlistKey): Promise<WishlistWriteResult> => {
      const key = normalizeKey(rawKey);
      if (!(await ensureReady())) {
        return failure(new Error('The wishlist could not be loaded.'));
      }
      // A key without a variant removes the product however it was saved.
      const targets = keysNow().filter((k) =>
        key.variantId ? sameItem(k, key) : k.productId === key.productId
      );
      if (targets.length === 0) return { ok: true };
      const session = sessionRef.current;
      const client = getClient();

      if (!isMemberRef.current) {
        let after = keysNow();
        for (const target of targets) after = client.wishlist.local.remove(target);
        if (after.some((k) => targets.some((t) => sameItem(k, t)))) {
          return failure(new Error('The wishlist could not be changed.'));
        }
        commit({ status: 'ready', keys: after });
        return { ok: true };
      }

      const tokens = new Map(targets.map((t) => [itemId(t), claimWrite(t)] as const));
      commit({
        status: 'ready',
        keys: keysNow().filter((k) => !targets.some((t) => sameItem(k, t))),
      });
      const write = queueRef.current.then(async (): Promise<WishlistWriteResult> => {
        // Same rule as `add`: a change queued under another session never reaches this one.
        if (session !== sessionRef.current) {
          return failure(new Error('The session changed before this change was saved.'), true);
        }
        const failed: WishlistKey[] = [];
        let firstError: unknown = null;
        for (const target of targets) {
          try {
            await client.wishlist.remove(target);
          } catch (error) {
            failed.push(target);
            firstError ??= error;
          }
        }
        if (failed.length === 0) return { ok: true };
        console.error('Failed to remove from the wishlist:', firstError);
        // Put back only what the server did not remove AND only items this write is still the
        // newest for: a newer add or remove of the same item owns what the list shows now. The
        // merge also never duplicates an item that is already on the list again.
        const live =
          session === sessionRef.current
            ? failed.filter((t) => isLatestWrite(t, tokens.get(itemId(t)) ?? -1))
            : [];
        if (live.length > 0) {
          commit({ status: 'ready', keys: mergeKeys(live, keysNow()) });
        }
        return failure(firstError, live.length === 0);
      });
      queueRef.current = write;
      return write;
    },
    [claimWrite, commit, ensureReady, isLatestWrite, keysNow]
  );

  const toggle = useCallback(
    async (key: WishlistKey, options?: { product?: Product }): Promise<WishlistWriteResult> => {
      if (!(await ensureReady())) {
        return failure(new Error('The wishlist could not be loaded.'));
      }
      const saved = keysNow().some((k) =>
        key.variantId ? sameItem(k, normalizeKey(key)) : k.productId === key.productId
      );
      return saved ? remove(key) : add(key, options);
    },
    [add, remove, ensureReady, keysNow]
  );

  const isSaved = useCallback(
    (key: WishlistKey): boolean =>
      state.keys.some((k) => (key.variantId ? sameItem(k, normalizeKey(key)) : k.productId === key.productId)),
    [state.keys]
  );

  // `retry()` reloads through the same path as a first load, so for a signed-in shopper with a
  // guest list still in the browser it retries the merge AND the read.
  const retry = useCallback(async () => {
    // A retry wants a fresh answer, never the list `login()` read earlier.
    if (seedRef) seedRef.current = null;
    await load();
  }, [load, seedRef]);

  const prune = useCallback(
    (productIds: string[]) => {
      if (productIds.length === 0 || stateRef.current.status !== 'ready') return;
      const drop = new Set(productIds);
      if (!isMemberRef.current) {
        // The browser list is the guest's only copy: clean it, so the 100 item limit is not
        // eaten by products that no longer exist.
        const client = getClient();
        for (const key of client.wishlist.local.keys()) {
          if (drop.has(key.productId)) client.wishlist.local.remove(key);
        }
      }
      // A signed-in customer's list is the server's to change: hide only.
      commit({ status: 'ready', keys: keysNow().filter((k) => !drop.has(k.productId)) });
    },
    [commit, keysNow]
  );

  const value = useMemo<UseWishlistResult>(
    () => ({
      status: state.status,
      keys: state.keys,
      count: new Set(state.keys.map((k) => k.productId)).size,
      isSaved,
      toggle,
      add,
      remove,
      retry,
      isMember,
      prune,
      sessionKey: authKey,
    }),
    [state, isSaved, toggle, add, remove, retry, isMember, prune, authKey]
  );

  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}
