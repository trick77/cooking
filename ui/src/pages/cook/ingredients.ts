// Matching a step's text to the ingredients it mentions (cook mode).

import type { Ingredient } from "../../api/types";

// escapeRegExp quotes the ingredient name for a RegExp.
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// ingredientsForStep picks the ingredients whose name occurs in the step text
// at a word start, case-insensitively: "Zwiebel" matches "Zwiebeln hacken" and
// "die zwiebel", but "Ei" matches neither "Reis" nor "Teig".
export function ingredientsForStep(
  stepText: string,
  ingredients: Ingredient[],
): Ingredient[] {
  return ingredients.filter((ingredient) => {
    const name = ingredient.name.trim();
    if (name === "") return false;
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}])${escapeRegExp(name)}`,
      "iu",
    );
    return pattern.test(stepText);
  });
}
