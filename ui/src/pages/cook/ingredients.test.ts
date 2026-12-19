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

test("matches a plural or case ending, but no other word", () => {
  // "Ei" is "Ei", "Eier" and "Eiern", never "ein" or "einrühren".
  const names = [ingredient("Ei")];
  expect(ingredientsForStep("2 Ei schlagen", names)).toHaveLength(1);
  expect(ingredientsForStep("Die Eier schlagen", names)).toHaveLength(1);
  expect(ingredientsForStep("Die Eiern trennen", names)).toHaveLength(1);
  expect(ingredientsForStep("Ein Gemüse einrühren", names)).toHaveLength(0);
  expect(ingredientsForStep("eine Zwiebel dazu", names)).toHaveLength(0);
});

test("matches the plural of a consonant stem and the genitive", () => {
  expect(
    ingredientsForStep("Die Zwiebeln hacken", [ingredient("Zwiebel")]),
  ).toHaveLength(1);
  expect(
    ingredientsForStep("Das Mehl sieben", [ingredient("Mehl")]),
  ).toHaveLength(1);
  expect(
    ingredientsForStep("Die Mehls menge reicht", [ingredient("Mehl")]),
  ).toHaveLength(1);
  expect(
    ingredientsForStep("Suppen und Saucen", [ingredient("Suppe")]),
  ).toHaveLength(1);
});

test("umlauts match in both spellings at the word end", () => {
  expect(
    ingredientsForStep("Käse darüber, Käsesorte egal", [ingredient("Käse")]),
  ).toHaveLength(1);
  expect(
    ingredientsForStep("Den Käse reiben", [ingredient("Käse")]),
  ).toHaveLength(1);
});
