'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/core/lib/navigation';
import type { Product, ProductQueryParams, PublicMetafieldDefinition } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import {
  buildProductQuery,
  isFilterableMetafield,
  listingSignature,
  LISTING_SORTS,
  METAFIELD_URL_PREFIX,
  readListingUrlState,
  selectedMetafieldsKey,
} from '@/core/lib/listing-query';
import { useListingSeed } from '@/core/providers/listing-seed';
import { useRegion } from '@/core/providers/store-provider';

/**
 * How the URL becomes a query (page size, sort table, `mf_<key>` facets, which
 * custom fields count as filterable) lives in `@/core/lib/listing-query`, shared
 * with the server page that renders the first page of `/products`.
 */

export type SortOption = {
  labelKey: 'sortNewest' | 'sortNameAZ' | 'sortNameZA' | 'sortPriceLow' | 'sortPriceHigh';
  sortBy: ProductQueryParams['sortBy'];
  sortOrder: ProductQueryParams['sortOrder'];
};

export const sortOptions: SortOption[] = [
  { labelKey: 'sortNewest', ...LISTING_SORTS[0] },
  { labelKey: 'sortNameAZ', ...LISTING_SORTS[1] },
  { labelKey: 'sortNameZA', ...LISTING_SORTS[2] },
  { labelKey: 'sortPriceLow', ...LISTING_SORTS[3] },
  { labelKey: 'sortPriceHigh', ...LISTING_SORTS[4] },
];

export interface CategoryNode {
  id: string;
  name: string;
  image?: string | null;
  parentId?: string | null;
  children: CategoryNode[];
}

/** Collect all descendant IDs (including self) */
export function getAllDescendantIds(node: CategoryNode): string[] {
  const ids = [node.id];
  for (const child of node.children) {
    ids.push(...getAllDescendantIds(child));
  }
  return ids;
}

/** Check if a category or any of its descendants matches the selected ID */
export function isActiveInTree(node: CategoryNode, selectedId: string): boolean {
  if (node.id === selectedId) return true;
  return node.children.some((child) => isActiveInTree(child, selectedId));
}

export interface UseProductListingResult {
  /** Loaded products (accumulates across "load more" pages). */
  products: Product[];
  loading: boolean;
  loadingMore: boolean;
  page: number;
  totalPages: number;
  total: number;
  /** Facet sources. */
  categories: CategoryNode[];
  brands: Array<{ id: string; name: string }>;
  tags: Array<{ id: string; name: string }>;
  metafieldDefs: PublicMetafieldDefinition[];
  /**
   * Product counts per facet value, as `{ [definitionKey]: { [value]: n } }`.
   * Sourced from `getMetafieldFilters()`, which is the only endpoint that
   * carries counts — `getPublicMetafieldDefinitions()` returns declared
   * `enumValues` with no idea how many products actually use each one.
   *
   * Empty on a store where the call is unavailable or failed, so a renderer
   * must treat a missing entry as "no count to show" rather than as zero.
   */
  metafieldCounts: Record<string, Record<string, number>>;
  /** Current URL filter state. */
  searchQuery: string;
  categoryId: string;
  brandId: string;
  tagId: string;
  /** Price bounds from the URL (`?minPrice=` / `?maxPrice=`), '' when unset. */
  minPrice: string;
  maxPrice: string;
  /** Apply a price range. Pass '' for either end to clear that bound. */
  setPriceRange: (min: string, max: string) => void;
  sortIndex: number;
  /** Handlers. */
  handleLoadMore: () => void;
  /** Set/clear a raw URL query param (`category`, `brand`, `tag`, `sort`, …). */
  updateParam: (key: string, value: string) => void;
  handleCategorySelect: (id: string) => void;
  /** Read the currently-selected values for a given metafield definition. */
  getSelectedMetafieldValues: (key: string) => string[];
  /** Replace the selected values of a metafield facet. */
  setMetafieldValue: (key: string, values: string[]) => void;
}

/**
 * Product-listing behavior: URL-driven filters (search / category / brand /
 * tag / sort / metafield facets), product loading, and load-more pagination.
 * Pure data/behavior — rendering lives in `ui/product/product-listing.tsx`.
 *
 * Must be rendered inside a `<Suspense>` boundary (uses `useSearchParams`).
 */
export function useProductListing(): UseProductListingResult {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { regionId } = useRegion();

  // Everything the URL says about the query, read by the same function the
  // server page uses.
  const urlState = useMemo(() => readListingUrlState(searchParams), [searchParams]);
  const { search: searchQuery, categoryId, brandId, tagId, minPrice, maxPrice } = urlState;
  const sortIndex = urlState.sortIndex;

  // The server renders the first page of THIS url (`app/products/page.tsx`), so
  // the initial HTML carries real products. The seed answers the query only
  // while its signature equals the one this hook computes: same filters, sort,
  // page, facets and region. Anything else is fetched exactly as before.
  const listingSeed = useListingSeed();

  // Filterable custom-field definitions. Seeded when the URL selects a facet, so
  // the signature below can be computed before the browser has loaded them.
  const [metafieldDefs, setMetafieldDefs] = useState<PublicMetafieldDefinition[]>(
    listingSeed?.metafieldDefs ?? []
  );

  // Stable serialized signature of the selected metafield facets: the
  // `loadProducts` dependency, and the source of the SDK `metafields` shape.
  // `''` when nothing is selected, so the SDK call omits `metafields` entirely
  // and the backend short-circuits that filter branch.
  const metafieldsKey = useMemo(
    () =>
      selectedMetafieldsKey(
        urlState.metafields,
        metafieldDefs.map((d) => d.key)
      ),
    [urlState.metafields, metafieldDefs]
  );

  const querySignature = listingSignature(urlState, {
    regionId,
    metafieldsKey,
    page: urlState.page,
  });
  const seedApplies = !!listingSeed && listingSeed.signature === querySignature;

  const [products, setProducts] = useState<Product[]>(
    seedApplies && listingSeed ? listingSeed.products : []
  );
  // ⛔ A seeded listing starts with `loading` false. The spinner branch renders
  // instead of the grid while it is true, so a `true` here puts the spinner, not
  // the products, into the server HTML and the seed buys nothing.
  const [loading, setLoading] = useState(!seedApplies);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(seedApplies && listingSeed ? listingSeed.page : urlState.page);
  const [totalPages, setTotalPages] = useState(
    seedApplies && listingSeed ? listingSeed.totalPages : 1
  );
  const [total, setTotal] = useState(seedApplies && listingSeed ? listingSeed.total : 0);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [brands, setBrands] = useState<Array<{ id: string; name: string }>>([]);
  const [tags, setTags] = useState<Array<{ id: string; name: string }>>([]);
  const [metafieldCounts, setMetafieldCounts] = useState<Record<string, Record<string, number>>>(
    {}
  );

  // Load categories, brands, tags, and metafield definitions (for custom-field facets).
  // The metafield-definitions endpoint already returns only definitions
  // published to this sales channel; we filter client-side to the ones flagged
  // `filterable: true` and of a UI-renderable type.
  useEffect(() => {
    async function loadFilters() {
      const client = getClient();
      const [catRes, brandRes, tagRes, mfRes, mfCountRes] = await Promise.allSettled([
        client.getCategories(),
        client.getBrands(),
        client.getTags(),
        client.getPublicMetafieldDefinitions(),
        // Facet values WITH product counts. Fetched alongside the definitions
        // rather than instead of them: the definitions call is what decides
        // which facets render at all (filterable + renderable type), and this
        // one only enriches those with counts. Sales-channel and storefront modes
        // only — it throws in API-key mode, which allSettled absorbs.
        client.getMetafieldFilters(),
      ]);
      if (catRes.status === 'fulfilled') setCategories(catRes.value.categories as CategoryNode[]);
      if (brandRes.status === 'fulfilled') setBrands(brandRes.value.brands);
      if (tagRes.status === 'fulfilled') setTags(tagRes.value.tags);
      if (mfRes.status === 'fulfilled') {
        setMetafieldDefs(mfRes.value.definitions.filter(isFilterableMetafield));
      }
      if (mfCountRes.status === 'fulfilled') {
        const counts: Record<string, Record<string, number>> = {};
        for (const filter of mfCountRes.value.filters) {
          const byValue: Record<string, number> = {};
          for (const entry of filter.values) byValue[entry.value] = entry.count;
          counts[filter.key] = byValue;
        }
        setMetafieldCounts(counts);
      }
    }
    loadFilters();
  }, []);

  // Load products when filters change
  const loadProducts = useCallback(
    async (pageNum: number, append: boolean) => {
      try {
        if (append) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }

        const client = getClient();
        // Region switching re-runs the query so the grid re-prices, exactly like
        // changing a filter (`regionId` is part of the signature).
        const params = buildProductQuery(urlState, { regionId, metafieldsKey, page: pageNum });
        const result = await client.getProducts(params);

        if (append) {
          setProducts((prev) => [...prev, ...result.data]);
        } else {
          setProducts(result.data);
        }
        setTotalPages(result.meta.totalPages);
        setTotal(result.meta.total);
        setPage(pageNum);
      } catch (err) {
        console.error('Failed to load products:', err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [urlState, regionId, metafieldsKey]
  );

  // The signature of the query the products on screen answer. Starts as the
  // seed's when it applies, so the first effect run is a no-op. A ref holding the
  // signature rather than a flag spent on first use: React's dev-only double
  // effect run then cannot consume the seed and fetch anyway. The first run that
  // sees a different signature (a filter, a sort, a page, a region switch) loads.
  const loadedSignature = useRef<string | null>(seedApplies ? querySignature : null);

  useEffect(() => {
    if (loadedSignature.current === querySignature) return;
    loadedSignature.current = querySignature;
    // Client-side navigation to a URL the server has already rendered (the
    // crawlable prev/next links under the grid): the new seed arrives with the
    // new URL, so adopt it instead of fetching the same page a second time.
    if (listingSeed && listingSeed.signature === querySignature) {
      setProducts(listingSeed.products);
      setPage(listingSeed.page);
      setTotalPages(listingSeed.totalPages);
      setTotal(listingSeed.total);
      setLoading(false);
      return;
    }
    loadProducts(urlState.page, false);
  }, [loadProducts, querySignature, urlState.page, listingSeed]);

  function handleLoadMore() {
    if (page < totalPages && !loadingMore) {
      loadProducts(page + 1, true);
    }
  }

  function updateParam(key: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) {
      params.set(key, value);
    } else {
      params.delete(key);
    }
    // A different filter or sort is a different result set; keeping `?page=3`
    // would land the shopper on the third page of something they just changed.
    if (key !== 'page') params.delete('page');
    router.push(`/products?${params.toString()}`);
  }

  function handleCategorySelect(id: string) {
    updateParam('category', id);
  }

  /**
   * Set both price bounds in one navigation. Two `updateParam` calls would
   * race: each reads the CURRENT `searchParams` and pushes, so the second
   * would overwrite the first's key.
   */
  function setPriceRange(min: string, max: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (min) {
      params.set('minPrice', min);
    } else {
      params.delete('minPrice');
    }
    if (max) {
      params.set('maxPrice', max);
    } else {
      params.delete('maxPrice');
    }
    params.delete('page');
    router.push(`/products?${params.toString()}`);
  }

  /** Read the currently-selected values for a given metafield definition. */
  function getSelectedMetafieldValues(key: string): string[] {
    const raw = searchParams.get(`${METAFIELD_URL_PREFIX}${key}`);
    if (!raw) return [];
    return raw
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  }

  /**
   * Toggle one value on/off in a metafield facet's URL param. Multi-select
   * adds/removes from the list; single-select / boolean replace the value.
   */
  function setMetafieldValue(key: string, values: string[]) {
    updateParam(`${METAFIELD_URL_PREFIX}${key}`, values.join(','));
  }

  return {
    products,
    loading,
    loadingMore,
    page,
    totalPages,
    total,
    categories,
    brands,
    tags,
    metafieldDefs,
    metafieldCounts,
    searchQuery,
    categoryId,
    brandId,
    tagId,
    minPrice,
    maxPrice,
    setPriceRange,
    sortIndex,
    handleLoadMore,
    updateParam,
    handleCategorySelect,
    getSelectedMetafieldValues,
    setMetafieldValue,
  };
}
