'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { Product, PublicMetafieldDefinition } from 'brainerce';

/**
 * First-page product data fetched on the SERVER, handed to the client hooks so
 * the home grid and /products render real products in the initial HTML.
 *
 * Without it both pages were client-only: the server sent a spinner, the browser
 * fetched, and a crawler that does not run JavaScript saw an empty page for the
 * two most important URLs on the site.
 *
 * Delivered through context rather than props on `HomeClient` / `ProductListing`
 * on purpose: those components are overridden by every design pack and mirrored
 * in the design canvas, so a new prop has to be forwarded through each copy or
 * the seed is silently dropped. The hooks they all call are shared, so the seed
 * lives there.
 */
export interface HomeSeed {
  products: Product[];
  /** Region the server priced these in. A seed for another region is not used. */
  regionId: string | undefined;
}

export interface ListingSeed {
  products: Product[];
  page: number;
  totalPages: number;
  total: number;
  /** `listingSignature(...)` of the query the server ran. The hook uses the seed only when its own signature matches. */
  signature: string;
  /**
   * The filterable custom-field definitions the server resolved, only when the
   * URL selected a facet. Needed to compute the same signature in the browser
   * before the definitions load there.
   */
  metafieldDefs: PublicMetafieldDefinition[];
}

interface SeedValue {
  home: HomeSeed | null;
  listing: ListingSeed | null;
}

const SeedContext = createContext<SeedValue>({ home: null, listing: null });

export function ListingSeedProvider({
  home = null,
  listing = null,
  children,
}: {
  home?: HomeSeed | null;
  listing?: ListingSeed | null;
  children: ReactNode;
}) {
  return <SeedContext.Provider value={{ home, listing }}>{children}</SeedContext.Provider>;
}

export function useHomeSeed(): HomeSeed | null {
  return useContext(SeedContext).home;
}

export function useListingSeed(): ListingSeed | null {
  return useContext(SeedContext).listing;
}
