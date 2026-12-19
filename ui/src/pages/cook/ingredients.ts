// Matching a step's text to the ingredients it mentions (cook mode).

import type { Ingredient } from "../../api/types";

// escapeRegExp quotes the ingredient name for a RegExp.
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// wordEnd reports whether a following string starts outside the word (or is
// empty).
function wordEnd(text: string): boolean {
  return text === "" || !/[\p{L}\p{N}]/u.test(text[0]);
}

// weakStem reports whether the weak German endings (-n, -en, -e) may follow the
// name: they stick to a consonant or -e stem ("Zwiebeln", "Suppen"). After a
// vowel stem they are a different word: "Ei" is not "ein".
function weakStem(name: string): boolean {
  const last = name.slice(-1).toLowerCase();
  return !/^[aeiouäöü]$/.test(last) || last === "e";
}

// inflectionEndsWord says whether what follows the matched name ends that word:
// a word end right away, or one short German plural/case ending and then a word
// end (-er/-ern/-es/-s anywhere, -n/-en/-e on a weak stem). Anything longer is
// another word ("Ei" matches neither "ein" nor "einrühren").
function inflectionEndsWord(rest: string, name: string): boolean {
  if (wordEnd(rest)) return true;
  const strong = /^(?:ern|er|es|s)/.exec(rest);
  if (strong !== null && wordEnd(rest.slice(strong[0].length))) return true;
  const weak = /^(?:en|n|e)/.exec(rest);
  return weak !== null && weakStem(name) && wordEnd(rest.slice(weak[0].length));
}

// ingredientsForStep picks the ingredients whose name occurs in the step text
// at a word start and a word end (inflection allowed), case-insensitively,
// umlauts included: "Ei" matches "Ei", "Eier" and "Eiern" but neither "ein",
// "eine" nor "einrühren"; "Zwiebel" matches "Zwiebeln", "Mehl" matches "Mehls".
export function ingredientsForStep(
  stepText: string,
  ingredients: Ingredient[],
): Ingredient[] {
  return ingredients.filter((ingredient) => {
    const name = ingredient.name.trim();
    if (name === "") return false;
    const pattern = new RegExp(
      `(^|[^\\p{L}\\p{N}])${escapeRegExp(name)}`,
      "giu",
    );
    for (const match of stepText.matchAll(pattern)) {
      const end = (match.index ?? 0) + match[0].length;
      if (inflectionEndsWord(stepText.slice(end), name)) return true;
    }
    return false;
  });
}
