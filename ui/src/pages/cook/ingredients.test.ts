// ingredientsForStep: word start matching, case, umlauts, no inner words.

import type { Ingredient } from "../../api/types";

import { ingredientsForStep } from "./ingredients";

function ingredient(name: string): Ingredient {
  return { amount: null, unit: "", name, note: "", section: "" };
}

test("matches an ingredient at a word start, including a longer word", () => {
  const result = ingredientsForStep("Zwiebeln hacken", [
    ingredient("Zwiebel"),
    ingredient("Fleisch"),
  ]);
  expect(result.map((entry) => entry.name)).toEqual(["Zwiebel"]);
});

test("matches case-insensitively mid-sentence", () => {
  const result = ingredientsForStep("die zwiebel dazu geben", [
    ingredient("Zwiebel"),
  ]);
  expect(result).toHaveLength(1);
});

test("does not match inside another word", () => {
  const result = ingredientsForStep("Reis und Teig kneten", [ingredient("Ei")]);
  expect(result).toHaveLength(0);
});

test("matches names with umlauts in both spellings", () => {
  const stepText = "Die Äpfel schälen, die äpfel nicht kochen.";
  expect(ingredientsForStep(stepText, [ingredient("Äpfel")])).toHaveLength(1);
  expect(ingredientsForStep("apfel mus", [ingredient("Apfel")])).toHaveLength(
    1,
  );
});

test("treats punctuation as a word boundary and quotes nothing", () => {
  expect(
    ingredientsForStep("Salz, Pfeffer und (Zwiebel) dazu.", [
      ingredient("Zwiebel"),
    ]),
  ).toHaveLength(1);
  expect(
    ingredientsForStep("Eier schlagen", [ingredient("Ei"), ingredient("Eier")]),
  ).toHaveLength(2);
});

test("an empty ingredient name never matches", () => {
  expect(
    ingredientsForStep("Alles verrühren", [ingredient("  ")]),
  ).toHaveLength(0);
});
