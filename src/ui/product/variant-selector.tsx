'use client';

import { useMemo } from 'react';
import type { Product, ProductVariant } from 'brainerce';
import { getVariantOptions, getProductSwatches } from 'brainerce';
import { cn } from '@/core/lib/utils';

interface VariantSelectorProps {
  product: Product;
  selectedVariant: ProductVariant | null;
  onVariantChange: (variant: ProductVariant) => void;
  className?: string;
}

interface AttributeGroup {
  name: string;
  displayType: string;
  values: Array<{
    value: string;
    swatchColor?: string | null;
    swatchColor2?: string | null;
    swatchImageUrl?: string | null;
    variants: ProductVariant[];
  }>;
}

/**
 * Variant selector on the product page: one group per attribute (Size,
 * Color, …) rendered as pill buttons; merchant swatch metadata
 * (`swatchColor`, `swatchColor2`, `swatchImageUrl`) renders as a color/image
 * dot inside the pill. Selection state + matching logic are the contract.
 */
export function VariantSelector({
  product,
  selectedVariant,
  onVariantChange,
  className,
}: VariantSelectorProps) {
  const variants = useMemo(() => product.variants || [], [product.variants]);

  // Get swatch metadata from product attribute options
  const swatchData = useMemo(() => getProductSwatches(product), [product]);
  const swatchMap = useMemo(() => {
    const map = new Map<
      string,
      {
        displayType: string;
        options: Map<
          string,
          {
            swatchColor?: string | null;
            swatchColor2?: string | null;
            swatchImageUrl?: string | null;
          }
        >;
      }
    >();
    for (const attr of swatchData) {
      const optMap = new Map<
        string,
        {
          swatchColor?: string | null;
          swatchColor2?: string | null;
          swatchImageUrl?: string | null;
        }
      >();
      for (const opt of attr.options) {
        optMap.set(opt.name, {
          swatchColor: opt.swatchColor,
          swatchColor2: opt.swatchColor2,
          swatchImageUrl: opt.swatchImageUrl,
        });
      }
      map.set(attr.attributeName, { displayType: attr.displayType, options: optMap });
    }
    return map;
  }, [swatchData]);

  // Build attribute groups from variant data, enriched with swatch info
  const attributeGroups = useMemo<AttributeGroup[]>(() => {
    const groups = new Map<string, Map<string, ProductVariant[]>>();

    for (const variant of variants) {
      const options = getVariantOptions(variant);
      for (const { name, value } of options) {
        if (!groups.has(name)) {
          groups.set(name, new Map());
        }
        const valuesMap = groups.get(name)!;
        if (!valuesMap.has(value)) {
          valuesMap.set(value, []);
        }
        valuesMap.get(value)!.push(variant);
      }
    }

    return Array.from(groups.entries()).map(([name, valuesMap]) => {
      const attrSwatch = swatchMap.get(name);
      return {
        name,
        displayType: attrSwatch?.displayType || 'DROPDOWN',
        values: Array.from(valuesMap.entries()).map(([value, variantList]) => {
          const optSwatch = attrSwatch?.options.get(value);
          return {
            value,
            swatchColor: optSwatch?.swatchColor,
            swatchColor2: optSwatch?.swatchColor2,
            swatchImageUrl: optSwatch?.swatchImageUrl,
            variants: variantList,
          };
        }),
      };
    });
  }, [variants, swatchMap]);

  // Get currently selected attribute values
  const selectedOptions = useMemo(() => {
    if (!selectedVariant) return new Map<string, string>();
    const opts = getVariantOptions(selectedVariant);
    return new Map(opts.map(({ name, value }) => [name, value]));
  }, [selectedVariant]);

  // Find the variant that matches all selected attributes
  function findMatchingVariant(
    attributeName: string,
    newValue: string
  ): ProductVariant | undefined {
    const nextSelection = new Map(selectedOptions);
    nextSelection.set(attributeName, newValue);

    return variants.find((v) => {
      const opts = getVariantOptions(v);
      return Array.from(nextSelection.entries()).every(([name, value]) =>
        opts.some((o) => o.name === name && o.value === value)
      );
    });
  }

  if (attributeGroups.length === 0) return null;

  return (
    <div className={cn('space-y-5', className)}>
      {attributeGroups.map((group) => (
        <fieldset key={group.name} data-display-type={group.displayType}>
          <legend className="mb-2.5 text-sm font-semibold text-foreground">
            {group.name}
            {selectedOptions.get(group.name) && (
              <span className="font-normal text-muted-foreground">
                : {selectedOptions.get(group.name)}
              </span>
            )}
          </legend>
          <div className="flex flex-wrap gap-2">
            {group.values.map(({ value, swatchColor, swatchColor2, swatchImageUrl, variants: matchingVariants }) => {
              const isSelected = selectedOptions.get(group.name) === value;
              const matchedVariant = findMatchingVariant(group.name, value);
              const isAvailable = matchedVariant?.inventory?.canPurchase !== false;
              const hasSwatch = Boolean(swatchColor || swatchImageUrl);

              return (
                <button
                  key={value}
                  type="button"
                  disabled={!isAvailable}
                  aria-pressed={isSelected}
                  onClick={() => {
                    const variant = matchedVariant || matchingVariants[0];
                    if (variant) onVariantChange(variant);
                  }}
                  className={cn(
                    'inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors',
                    isSelected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-foreground hover:border-foreground',
                    !isAvailable && 'opacity-40 line-through'
                  )}
                >
                  {hasSwatch && (
                    <span
                      aria-hidden="true"
                      className="inline-block h-5 w-5 shrink-0 rounded-full border border-foreground/15 bg-cover bg-center"
                      style={
                        swatchImageUrl
                          ? { backgroundImage: `url(${swatchImageUrl})` }
                          : swatchColor2
                            ? {
                                background: `linear-gradient(135deg, ${swatchColor} 50%, ${swatchColor2} 50%)`,
                              }
                            : { backgroundColor: swatchColor ?? undefined }
                      }
                    />
                  )}
                  {value}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      {/* Variant-specific price + stock intentionally NOT repeated here — the
          buy box's PriceDisplay and StockBadge react to the selected variant
          via useProductPage(), so a strip here would duplicate them. */}
    </div>
  );
}
