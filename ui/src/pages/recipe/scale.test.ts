// The servings converter: scaleAmount and the row's amount text.

import type { Ingredient } from "../../api/types";

import { amountText, scaleAmount } from "./scale";

test("scaleAmount multiplies the amount by the factor", () => {
  expect(scaleAmount(400, 1.5)).toBe(600);
  expect(scaleAmount(2, 0.5)).toBe(1);
  expect(scaleAmount(100, 1)).toBe(100);
});

test("scaleAmount keeps a null amount empty", () => {
  expect(scaleAmount(null, 2)).toBeNull();
});

test("amountText renders the scaled amount with its unit", () => {
  const ingredient: Ingredient = {
    amount: 400,
    unit: "g",
    name: "Kalbfleisch",
    note: "",
    section: "",
  };
  expect(amountText(ingredient, 1.5)).toBe("600 g");
  expect(amountText({ ...ingredient, amount: null, unit: "g" }, 2)).toBe("");
  expect(amountText({ ...ingredient, unit: "" }, 2)).toBe("800");
});
