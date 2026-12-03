'use client';

/**
 * <ModifierGroupSelector> — bare-skeleton renderer for a single modifier
 * group (toppings, sauce, bread type, …) per PRD §8.4.
 *
 * DESIGN ME — modifier group on the product page; the group + selections
 * come from useProductPage() via props. The data contract is what matters:
 *
 *   - SINGLE   → renders as <input type="radio">,    max picks = 1
 *   - MULTIPLE → renders as <input type="checkbox">, picks bounded by min..max
 *   - effectiveMax === 0 → group is hidden entirely (variant-disable convention)
 *   - available === false → modifier is disabled with "Sold out" badge
 *   - free counter shows "{used} of {freeQuantity} free" when freeQuantity > 0
 *   - defaultModifierIds + isDefault drive first-render checked state
 *   - client-side guards mirror min/max (UX); the SERVER is authoritative — wire
 *     `MODIFIER_VALIDATION_FAILED` errors back to the user when add-to-cart fails
 *
 * The price-delta side: this component does NOT compute totals. The server
 * runs the free-allocation policy and returns the line's `unitPrice` /
 * `modifiers[]` / `modifiersTotal` snapshot — render those after add-to-cart.
 */

import type { Modifier, ModifierGroup } from 'brainerce';
import { useTranslations } from '@/core/lib/translations';
import { cn } from '@/core/lib/utils';

// The pure selection logic (defaults, validation, wire-format adapter) lives
// in core (zero markup) so that `core/hooks/use-product-page` never imports
// from `ui/`. Re-exported here for backward compatibility with existing imports.
export {
  buildInitialSelections,
  toModifierSelections,
  validateSelections,
} from '@/core/lib/product-options';

interface ModifierGroupSelectorProps {
  /**
   * Effective group as returned by `GET /products/:id` (overrides already
   * applied — `min`, `max`, `freeQuantity`, etc. are the values the server
   * will validate against for the active variant).
   */
  group: ModifierGroup;
  /** Currently-selected modifier IDs in click-order. */
  value: string[];
  onChange: (next: string[]) => void;
  /** Disable all controls (e.g., while add-to-cart is in flight). */
  disabled?: boolean;
}

export function ModifierGroupSelector({
  group,
  value,
  onChange,
  disabled = false,
}: ModifierGroupSelectorProps) {
  const t = useTranslations('productDetail');

  // PRD §7.2.2: variant-disable convention — group with effectiveMax=0 is hidden.
  if (group.max === 0) return null;

  const isSingle = group.selectionType === 'SINGLE';
  // Client-side bound — server is authoritative.
  const effectiveMax = isSingle ? 1 : (group.max ?? Infinity);

  const handleToggle = (modifierId: string, checked: boolean) => {
    if (disabled) return;

    if (isSingle) {
      // Radio behavior: replace the selection.
      onChange(checked ? [modifierId] : []);
      return;
    }

    if (checked) {
      if (value.length >= effectiveMax) return; // would exceed max — ignore the click
      if (value.includes(modifierId)) return;
      onChange([...value, modifierId]);
    } else {
      onChange(value.filter((id) => id !== modifierId));
    }
  };

  const sortedModifiers = [...group.modifiers].sort((a, b) => a.position - b.position);

  // Counter: how many of the picked items are within the "free" window.
  const usedFreeSlots = Math.min(value.length, group.freeQuantity);
  const showFreeCounter = group.freeQuantity > 0;

  return (
    <fieldset className="rounded-xl border p-5">
      <legend className="px-1.5 text-sm font-semibold text-foreground">
        <span>{group.name}</span>
        {group.required && (
          <span aria-hidden="true" className="text-destructive">
            {' '}
            *
          </span>
        )}
        <span className="font-normal text-muted-foreground"> {ruleSummary(group, t)}</span>
      </legend>

      {group.description && (
        <p className="mb-3 text-sm text-muted-foreground">{group.description}</p>
      )}

      {showFreeCounter && (
        <p aria-live="polite" className="mb-3 inline-flex rounded-full bg-secondary px-3 py-1 text-xs font-semibold">
          {t('freeCounter')
            .replace('{used}', String(usedFreeSlots))
            .replace('{free}', String(group.freeQuantity))}
        </p>
      )}

      <ul className="space-y-2">
        {sortedModifiers.map((modifier) => {
          const isChecked = value.includes(modifier.id);
          const isAtCap = !isSingle && !isChecked && value.length >= effectiveMax;
          const isDisabled = disabled || !modifier.available || isAtCap;

          return (
            <li key={modifier.id}>
              <label
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5 transition-colors',
                  isChecked ? 'border-primary bg-secondary/60' : 'border-border',
                  isDisabled ? 'cursor-default opacity-50' : 'hover:border-foreground/40'
                )}
              >
                <input
                  type={isSingle ? 'radio' : 'checkbox'}
                  name={`modifier-group-${group.id}`}
                  value={modifier.id}
                  checked={isChecked}
                  disabled={isDisabled}
                  onChange={(e) => handleToggle(modifier.id, e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <span className="flex-1 text-sm font-medium text-foreground">{modifier.name}</span>
                <ModifierPriceLabel modifier={modifier} />
                {!modifier.available && (
                  <span aria-label={t('soldOut')} className="badge-destructive">
                    {t('soldOut')}
                  </span>
                )}
              </label>
              {modifier.description && (
                <p className="mt-1 ps-7 text-xs text-muted-foreground">{modifier.description}</p>
              )}
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

/**
 * Renders the modifier's price contribution next to its name.
 *
 * Negative deltas display with a leading minus sign (downsell modifiers per
 * PRD §6.3.4); zero-delta modifiers render nothing — silence is the right
 * affordance for a free option.
 */
function ModifierPriceLabel({ modifier }: { modifier: Modifier }) {
  const delta = parseFloat(modifier.priceDelta);
  if (Number.isNaN(delta) || delta === 0) return null;
  const sign = delta > 0 ? '+' : '';
  return (
    <span className="text-sm font-semibold text-muted-foreground">
      {sign}
      {modifier.priceDelta}
    </span>
  );
}

function ruleSummary(group: ModifierGroup, t: (key: string) => string): string {
  const parts: string[] = [];
  if (group.selectionType === 'SINGLE') {
    parts.push(t('pickOne'));
  } else if (group.max != null) {
    if (group.min === 0) parts.push(t('upTo').replace('{max}', String(group.max)));
    else if (group.min === group.max)
      parts.push(t('pickExactly').replace('{min}', String(group.min)));
    else
      parts.push(
        t('pickRange').replace('{min}', String(group.min)).replace('{max}', String(group.max))
      );
  } else if (group.min > 0) {
    parts.push(t('atLeast').replace('{min}', String(group.min)));
  }
  return parts.length ? `(${parts.join(', ')})` : '';
}
