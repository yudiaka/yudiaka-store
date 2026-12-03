import type { ProductQueryParams, PublicMetafieldDefinition } from 'brainerce';
import { clampSearchQuery } from '@/core/lib/search-query';

/**
 * The product-listing query, in one plain module shared by the server page and
 * the client hook.
 *
 * `/products` renders its first page on the SERVER from the URL
 * (`app/products/page.tsx`), and `use-product-listing.ts` decides in the browser
 * whether that seed still answers the query it would have run. Both must derive
 * the SAME query and the SAME signature from the same URL, or the seed is either
 * thrown away (a wasted round trip and a spinner flash) or shown for a query it
 * does not match (the wrong products). Two copies of this logic would drift, so
 * there is one.
 *
 * No `'use client'` directive on purpose: a non-component export crossing that
 * boundary into a server component becomes a client reference, not a value.
 */
export const LISTING_PAGE_SIZE = 20;

/** Number of products the homepage's featured grid shows. */
export const HOME_FEATURED_LIMIT = 8;

/** Metafield facets travel in the URL as `mf_<key>=v1,v2`. */
export const METAFIELD_URL_PREFIX = 'mf_';

/** Sort choices by `?sort=` index. Index 0 (newest first) is the default. */
export const LISTING_SORTS = [
  { sortBy: 'createdAt', sortOrder: 'desc' },
  { sortBy: 'name', sortOrder: 'asc' },
  { sortBy: 'name', sortOrder: 'desc' },
  { sortBy: 'price', sortOrder: 'asc' },
  { sortBy: 'price', sortOrder: 'desc' },
] as const satisfies ReadonlyArray<{
  sortBy: NonNullable<ProductQueryParams['sortBy']>;
  sortOrder: NonNullable<ProductQueryParams['sortOrder']>;
}>;

/** Only these custom-field types render as a facet, and so only these filter. */
const FILTERABLE_METAFIELD_TYPES = new Set(['SELECT', 'MULTI_SELECT', 'BOOLEAN']);

export function isFilterableMetafield(def: PublicMetafieldDefinition): boolean {
  return def.filterable === true && FILTERABLE_METAFIELD_TYPES.has(def.type);
}

/** What both `URLSearchParams` and a server `searchParams` object can answer. */
export interface ListingParamSource {
  get(name: string): string | null;
  keys(): Iterable<string>;
}

/** Wrap a Next.js server `searchParams` object so it reads like `URLSearchParams`. */
export function paramSourceFromObject(
  query: Record<string, string | string[] | undefined>
): ListingParamSource {
  const first = (value: string | string[] | undefined): string | null =>
    Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
  return {
    get: (name) => first(query[name]),
    keys: () => Object.keys(query),
  };
}

export interface ListingUrlState {
  search: string;
  categoryId: string;
  brandId: string;
  tagId: string;
  minPrice: string;
  maxPrice: string;
  sortIndex: number;
  /** 1-based page named by `?page=`; 1 when absent or not a positive integer. */
  page: number;
  /** Raw `mf_<key>` values by metafield key. */
  metafields: Record<string, string>;
}

const MAX_PAGE = 1000;

export function readListingUrlState(source: ListingParamSource): ListingUrlState {
  const metafields: Record<string, string> = {};
  for (const key of source.keys()) {
    if (!key.startsWith(METAFIELD_URL_PREFIX)) continue;
    const raw = source.get(key);
    if (raw) metafields[key.slice(METAFIELD_URL_PREFIX.length)] = raw;
  }
  const pageNum = parseInt(source.get('page') ?? '', 10);
  return {
    search: clampSearchQuery(source.get('search')),
    categoryId: source.get('category') || '',
    brandId: source.get('brand') || '',
    tagId: source.get('tag') || '',
    // `minPrice` / `maxPrice` are discrete top-level query keys on getProducts;
    // there is no `filters` object, and the SDK builds its query string from a
    // fixed whitelist, so a misspelt key is dropped silently and the caller gets
    // a 200 of unfiltered results rather than an error.
    minPrice: source.get('minPrice') || '',
    maxPrice: source.get('maxPrice') || '',
    sortIndex: parseInt(source.get('sort') ?? '', 10) || 0,
    page: Number.isFinite(pageNum) && pageNum >= 1 ? Math.min(pageNum, MAX_PAGE) : 1,
    metafields,
  };
}

/** The sort the URL selects, falling back to newest-first for an unknown index. */
export function listingSort(state: Pick<ListingUrlState, 'sortIndex'>) {
  return LISTING_SORTS[state.sortIndex] ?? LISTING_SORTS[0];
}

/**
 * Stable signature of the selected metafield facets, in `key=v1,v2` segments
 * joined by `&` and sorted. Only keys named in `filterableKeys` count: a facet
 * the store does not expose as filterable is ignored, exactly as the listing UI
 * ignores it. `''` when nothing is selected, so the SDK call omits `metafields`
 * entirely and the backend short-circuits that filter branch.
 */
export function selectedMetafieldsKey(
  metafields: Record<string, string>,
  filterableKeys: readonly string[]
): string {
  const parts: string[] = [];
  for (const key of filterableKeys) {
    const raw = metafields[key];
    if (raw) parts.push(`${key}=${raw}`);
  }
  return parts.sort().join('&');
}

interface QueryOptions {
  regionId: string | undefined;
  metafieldsKey: string;
  page: number;
}

/**
 * The `getProducts` params for a URL state. The one place that knows how a URL
 * becomes a query; the server page and the client hook both call it.
 *
 * ⛔ Region belongs on every product read. Omit it and the grid quotes the
 * DEFAULT region's prices to every shopper on earth, on a page that looks
 * perfectly correct. `undefined` on a store with no regions, and the SDK then
 * omits the param.
 */
export function buildProductQuery(state: ListingUrlState, opts: QueryOptions): ProductQueryParams {
  const sort = listingSort(state);
  const params: ProductQueryParams = {
    page: opts.page,
    limit: LISTING_PAGE_SIZE,
    sortBy: sort.sortBy,
    sortOrder: sort.sortOrder,
  };
  if (opts.regionId) params.regionId = opts.regionId;
  if (state.search) params.search = state.search;
  if (state.categoryId) params.categories = state.categoryId;
  if (state.brandId) params.brands = state.brandId;
  if (state.tagId) params.tags = state.tagId;
  // Sent only when the shopper set a bound, and only when it parses as a number:
  // `minPrice`/`maxPrice` are typed `number`, and a NaN would serialize into the
  // query string and filter everything out. An unset bound is simply omitted.
  const minPriceNum = state.minPrice === '' ? NaN : Number(state.minPrice);
  const maxPriceNum = state.maxPrice === '' ? NaN : Number(state.maxPrice);
  if (Number.isFinite(minPriceNum)) params.minPrice = minPriceNum;
  if (Number.isFinite(maxPriceNum)) params.maxPrice = maxPriceNum;
  if (opts.metafieldsKey) {
    const mf: Record<string, string[]> = {};
    for (const segment of opts.metafieldsKey.split('&')) {
      const eq = segment.indexOf('=');
      if (eq < 0) continue;
      const values = segment
        .slice(eq + 1)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (values.length > 0) mf[segment.slice(0, eq)] = values;
    }
    if (Object.keys(mf).length > 0) params.metafields = mf;
  }
  return params;
}

/**
 * Everything that decides WHICH products a query returns, as one string. A seed
 * is valid for exactly the signature it was fetched at.
 */
export function listingSignature(state: ListingUrlState, opts: QueryOptions): string {
  const sort = listingSort(state);
  return [
    opts.regionId ?? '',
    state.search,
    state.categoryId,
    state.brandId,
    state.tagId,
    state.minPrice,
    state.maxPrice,
    sort.sortBy,
    sort.sortOrder,
    opts.metafieldsKey,
    opts.page,
  ].join('|');
}
