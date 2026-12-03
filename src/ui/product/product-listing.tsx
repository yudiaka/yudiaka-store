'use client';

import {
  useProductListing,
  sortOptions,
  type CategoryNode,
} from '@/core/hooks/use-product-listing';
import { ProductGrid } from '@/ui/product/product-grid';
import { LoadingSpinner } from '@/ui/shared/loading-spinner';
import { SelectMenu, type SelectMenuOption } from '@/ui/shared/select-menu';
import { useState } from 'react';
import { useTranslations } from '@/core/lib/translations';

/**
 * Flatten the category tree into indented options so nested categories stay
 * selectable in the styled dropdown.
 */
function flattenCategories(items: CategoryNode[], depth = 0): SelectMenuOption[] {
  return items.flatMap((node) => [
    { value: node.id, label: `${'— '.repeat(depth)}${node.name}` },
    ...flattenCategories(node.children, depth + 1),
  ]);
}

/** Shimmer skeleton card shown while the grid loads — no layout jump. */
function SkeletonGrid() {
  return (
    <div
      className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4 lg:gap-6"
      role="status"
      aria-label="Loading"
    >
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="card overflow-hidden">
          <div className="aspect-square animate-pulse bg-secondary" />
          <div className="space-y-2.5 p-4">
            <div className="h-4 w-3/4 animate-pulse rounded bg-secondary" />
            <div className="h-4 w-1/3 animate-pulse rounded bg-secondary" />
            <div className="mt-2 h-9 w-full animate-pulse rounded-full bg-secondary" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Append a product count to a facet value label when one is known.
 *
 * `metafieldCounts` comes from `getMetafieldFilters()`, which not every mode
 * or store can answer — a missing entry means "no count available", NOT zero,
 * so the bare label is returned unchanged rather than showing "(0)" on a facet
 * that may well have products behind it.
 */
function withCount(label: string, count: number | undefined): string {
  return typeof count === 'number' ? `${label} (${count})` : label;
}

/**
 * Product listing page: page header band, filter/sort toolbar, grid,
 * load-more. All data and URL-state behavior comes from `useProductListing`;
 * this component is presentation only. Must be rendered inside `<Suspense>`
 * (URL params).
 */
export function ProductListing() {
  const t = useTranslations('products');
  const tc = useTranslations('common');

  const {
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
  } = useProductListing();

  // Draft bounds. Held locally so typing does not refetch on every keystroke;
  // `setPriceRange` pushes both to the URL in one navigation on submit. Seeded
  // from the URL and re-seeded whenever it changes (including a back button or
  // a "clear filters" that wipes the params).
  const [priceDraft, setPriceDraft] = useState({ min: minPrice, max: maxPrice });
  const [priceDraftKey, setPriceDraftKey] = useState(`${minPrice}|${maxPrice}`);
  if (priceDraftKey !== `${minPrice}|${maxPrice}`) {
    setPriceDraftKey(`${minPrice}|${maxPrice}`);
    setPriceDraft({ min: minPrice, max: maxPrice });
  }

  return (
    <section>
      {/* Page header band */}
      <header className="wash-hero relative overflow-hidden">
        <div className="container-page py-10 text-center lg:py-14">
          <h1 className="text-4xl sm:text-5xl">
            {searchQuery ? `${t('searchPrefix')} "${searchQuery}"` : t('allProducts')}
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
            {searchQuery ? (
              !loading && (
                <>
                  {total} {total === 1 ? tc('product') : tc('products')} {tc('found')}
                </>
              )
            ) : (
              t('listingSubtitle')
            )}
          </p>
        </div>
      </header>

      <div className="container-page pb-16 pt-8 lg:pb-20">
        {/* Filters + sort toolbar */}
        <div className="mb-8 flex flex-wrap items-center gap-3">
          {/* Category filter — nested tree flattened into a select */}
          {categories.length > 0 && (
            <SelectMenu
              value={categoryId}
              options={[{ value: '', label: tc('all') }, ...flattenCategories(categories)]}
              onChange={(v) => (v ? handleCategorySelect(v) : updateParam('category', ''))}
              ariaLabel={t('filtersLabel')}
            />
          )}

          {/* Price range. `minPrice` / `maxPrice` are discrete top-level keys
              on getProducts — there is no `filters` object, and an unknown key
              is dropped by the SDK's whitelist before the request goes out.
              Always rendered: unlike brands/tags there is no list to be empty,
              and an empty pair of bounds simply filters nothing. */}
          <form
            className="flex max-w-full items-center gap-2 rounded-full border bg-background px-3 py-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              setPriceRange(priceDraft.min, priceDraft.max);
            }}
          >
            <span className="text-muted-foreground text-sm font-medium">{t('priceLabel')}</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={priceDraft.min}
              onChange={(event) => setPriceDraft((d) => ({ ...d, min: event.target.value }))}
              aria-label={t('priceMin')}
              placeholder={t('priceMin')}
              className="h-8 w-16 min-w-0 rounded-full sm:w-20 border-0 bg-transparent px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            />
            <span aria-hidden="true" className="text-muted-foreground">
              &ndash;
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={priceDraft.max}
              onChange={(event) => setPriceDraft((d) => ({ ...d, max: event.target.value }))}
              aria-label={t('priceMax')}
              placeholder={t('priceMax')}
              className="h-8 w-16 min-w-0 rounded-full sm:w-20 border-0 bg-transparent px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            />
            <button type="submit" className="btn-outline btn-sm h-8 rounded-full px-3">
              {tc('apply')}
            </button>
          </form>

          {/* Brand Filter */}
          {brands.length > 0 && (
            <SelectMenu
              value={brandId}
              options={[
                { value: '', label: t('allBrands') },
                ...brands.map((b) => ({ value: b.id, label: b.name })),
              ]}
              onChange={(v) => updateParam('brand', v)}
              ariaLabel={t('allBrands')}
            />
          )}

          {/* Tag Filter */}
          {tags.length > 0 && (
            <SelectMenu
              value={tagId}
              options={[
                { value: '', label: t('allTags') },
                ...tags.map((tg) => ({ value: tg.id, label: tg.name })),
              ]}
              onChange={(v) => updateParam('tag', v)}
              ariaLabel={t('allTags')}
            />
          )}

          {/* Custom-field (metafield) facets — rendered per definition type.
              Only definitions flagged `filterable: true` and published to
              this sales channel reach this list. */}
          {metafieldDefs.map((def) => {
            const selected = getSelectedMetafieldValues(def.key);
            const counts = metafieldCounts[def.key];

            if (def.type === 'BOOLEAN') {
              const isOn = selected.includes('true');
              return (
                <label
                  key={def.id}
                  className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border bg-background px-4 text-sm font-medium"
                >
                  <input
                    type="checkbox"
                    checked={isOn}
                    onChange={(e) => setMetafieldValue(def.key, e.target.checked ? ['true'] : [])}
                    className="h-4 w-4 accent-primary"
                  />
                  {def.name}
                </label>
              );
            }

            if (def.type === 'SELECT') {
              return (
                <SelectMenu
                  key={def.id}
                  value={selected[0] || ''}
                  options={[
                    { value: '', label: `${tc('all')} ${def.name}` },
                    ...(def.enumValues || []).map((v) => ({
                      value: v.value,
                      label: withCount(v.label || v.value, counts?.[v.value]),
                    })),
                  ]}
                  onChange={(v) => setMetafieldValue(def.key, v ? [v] : [])}
                  ariaLabel={def.name}
                />
              );
            }

            // MULTI_SELECT — checkbox toggles. Each click adds/removes one value.
            return (
              <fieldset
                key={def.id}
                className="inline-flex flex-wrap items-center gap-2 rounded-full border bg-background px-4 py-2"
              >
                <legend className="sr-only">{def.name}</legend>
                <span className="text-sm font-medium text-muted-foreground">{def.name}:</span>
                {(def.enumValues || []).map((v) => {
                  const active = selected.includes(v.value);
                  return (
                    <label
                      key={v.value}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() =>
                          setMetafieldValue(
                            def.key,
                            active ? selected.filter((s) => s !== v.value) : [...selected, v.value]
                          )
                        }
                        className="h-4 w-4 accent-primary"
                      />
                      {withCount(v.label || v.value, counts?.[v.value])}
                    </label>
                  );
                })}
              </fieldset>
            );
          })}

          {/* Result count + sort — pushed to the end of the toolbar */}
          <div className="ms-auto flex items-center gap-3">
            {!loading && (
              <p className="hidden text-sm text-muted-foreground sm:block">
                {total} {total === 1 ? tc('product') : tc('products')}
              </p>
            )}
            <SelectMenu
              value={String(sortIndex)}
              options={sortOptions.map((opt, idx) => ({
                value: String(idx),
                label: t(opt.labelKey),
              }))}
              onChange={(v) => updateParam('sort', v)}
              ariaLabel={tc('sortBy')}
            />
          </div>
        </div>

        {/* Products Grid */}
        {loading ? (
          <SkeletonGrid />
        ) : (
          <>
            <ProductGrid
              products={products}
              filtered={Boolean(
                searchQuery ||
                  categoryId ||
                  brandId ||
                  tagId ||
                  minPrice ||
                  maxPrice ||
                  metafieldDefs.some((d) => getSelectedMetafieldValues(d.key).length > 0)
              )}
            />

            {/* Load More */}
            {page < totalPages && (
              <div className="mt-10 flex justify-center">
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="btn-outline btn-md min-w-44"
                >
                  {loadingMore ? <LoadingSpinner size="sm" /> : t('loadMore')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
