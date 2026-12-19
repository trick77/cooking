// The servings converter: scaling one ingredient amount between servings.

import type { Ingredient } from "../../api/types";
import { formatAmount } from "../../components/format";

// scaleAmount multiplies an amount by the chosen/recipe servings ratio (for
// example 6/4 = 1.5); a null amount ("etwas", "nach Belieben") stays empty.
export function scaleAmount(
  amount: number | null,
  factor: number,
): number | null {
  if (amount === null) return null;
  return amount * factor;
}

// amountText is the "200 g" of one row: the scaled amount with its unit,
// rendered with formatAmount; a null amount stays empty.
export function amountText(ingredient: Ingredient, factor: number): string {
  if (ingredient.amount === null) return "";
  return [formatAmount(scaleAmount(ingredient.amount, factor)), ingredient.unit]
    .filter((part) => part !== "")
    .join(" ");
}
