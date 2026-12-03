/**
 * Pure product-option logic (zero markup) shared by `core/hooks/use-product-page`
 * and the `ui/product` option components. Moved verbatim from
 * `customization-fields.tsx` / `modifier-group-selector.tsx` so that core
 * never depends on `ui/` — the UI components re-export these for
 * backward compatibility.
 */

import type { ModifierGroup, ModifierSelection, ProductCustomizationField } from 'brainerce';

export type CustomizationValues = Record<string, unknown>;

export function validateCustomization(
  fields: ProductCustomizationField[],
  values: CustomizationValues
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const value = values[field.key];
    const empty =
      value === undefined ||
      value === null ||
      value === '' ||
      (Array.isArray(value) && value.length === 0);

    if (field.required && empty) {
      errors[field.key] = 'required';
      continue;
    }
    if (empty) continue;

    if (field.type === 'SELECT') {
      const allowed = (field.enumValues ?? []).map((o) => o.value);
      if (typeof value !== 'string' || !allowed.includes(value)) {
        errors[field.key] = 'invalidOption';
      }
    }
    if (field.type === 'MULTI_SELECT') {
      const allowed = (field.enumValues ?? []).map((o) => o.value);
      if (
        !Array.isArray(value) ||
        !(value as unknown[]).every((v) => typeof v === 'string' && allowed.includes(v as string))
      ) {
        errors[field.key] = 'invalidOption';
      }
    }
  }
  return errors;
}

/**
 * Lightweight client-side validation that mirrors the server's checks. Use
 * this to gate the add-to-cart button — but always treat the server's 400
 * (`MODIFIER_VALIDATION_FAILED`) as the authoritative answer.
 */
export function validateSelections(
  groups: ModifierGroup[],
  selections: Record<string, string[]>
): string | null {
  for (const group of groups) {
    if (group.max === 0) continue; // disabled-for-variant — skip
    const picks = selections[group.id] ?? [];
    if (group.required && picks.length === 0) {
      return `${group.name} is required`;
    }
    if (picks.length < group.min) {
      return `Pick at least ${group.min} from ${group.name}`;
    }
    if (group.max != null && picks.length > group.max) {
      return `Pick at most ${group.max} from ${group.name}`;
    }
    if (group.selectionType === 'SINGLE' && picks.length > 1) {
      return `Only one option allowed in ${group.name}`;
    }
  }
  return null;
}

/**
 * Adapter: convert the local Record<groupId, modifierIds> shape used by the
 * selector component into the wire-format `ModifierSelection[]` array the SDK
 * expects on `addToCart` / `updateCartItem`.
 */
export function toModifierSelections(
  groups: ModifierGroup[],
  selections: Record<string, string[]>
): ModifierSelection[] {
  const out: ModifierSelection[] = [];
  for (const group of groups) {
    if (group.max === 0) continue;
    const picks = selections[group.id] ?? [];
    if (picks.length === 0) continue;
    out.push({ modifierGroupId: group.id, modifierIds: picks });
  }
  return out;
}

/**
 * Build the initial selection map from the group's defaults — call once on
 * first render for each group. Honors `defaultModifierIds` first (per-attach
 * defaults), falling back to per-modifier `isDefault` flags. Sold-out
 * modifiers are filtered out so the user doesn't start with an invalid pick.
 */
export function buildInitialSelections(groups: ModifierGroup[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const group of groups) {
    if (group.max === 0) continue;
    const fromDefaults = group.defaultModifierIds ?? [];
    const fromIsDefault = group.modifiers
      .filter((m) => m.isDefault && m.available)
      .map((m) => m.id);
    const merged =
      fromDefaults.length > 0
        ? fromDefaults.filter((id) => group.modifiers.some((m) => m.id === id && m.available))
        : fromIsDefault;
    // Cap by max for SINGLE groups — defaults can't violate selection rules.
    const capped = group.selectionType === 'SINGLE' ? merged.slice(0, 1) : merged;
    if (capped.length > 0) out[group.id] = capped;
  }
  return out;
}
