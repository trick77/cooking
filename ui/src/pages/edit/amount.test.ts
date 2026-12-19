// parseAmount: the amount field accepts decimals with dot or comma, fractions,
// unicode fractions and mixed numbers; anything else is a problem, not a
// silently dropped amount.

import { amountProblem, AMOUNT_PROBLEM, parseAmount } from "./amount";

test("parses decimals with a dot", () => {
  expect(parseAmount("1.5")).toBe(1.5);
  expect(parseAmount("0.25")).toBe(0.25);
  expect(parseAmount("3")).toBe(3);
});

test("parses decimals with a comma", () => {
  expect(parseAmount("1,5")).toBe(1.5);
});

test("parses fractions", () => {
  expect(parseAmount("1/2")).toBe(0.5);
  expect(parseAmount("1/4")).toBe(0.25);
  expect(parseAmount("1 1/2")).toBe(1.5);
});

test("empty and unparsable text is no amount", () => {
  expect(parseAmount("")).toBeNull();
  expect(parseAmount("   ")).toBeNull();
  expect(parseAmount("etwas")).toBeNull();
  expect(parseAmount(".")).toBeNull();
  expect(parseAmount("1/0")).toBeNull();
});

test("parses unicode fractions and mixed numbers", () => {
  expect(parseAmount("½")).toBe(0.5);
  expect(parseAmount("¼")).toBe(0.25);
  expect(parseAmount("¾")).toBe(0.75);
  expect(parseAmount("1 ½")).toBe(1.5);
  expect(parseAmount("2 ⅓")).toBeCloseTo(2 + 1 / 3);
});

test("a text that is no number is a problem, not a missing amount", () => {
  expect(amountProblem("")).toBeNull();
  expect(amountProblem("   ")).toBeNull();
  expect(amountProblem("200")).toBeNull();
  expect(amountProblem("1 1/2")).toBeNull();
  expect(amountProblem("2-3")).toBe(AMOUNT_PROBLEM);
  expect(amountProblem("ca. 200")).toBe(AMOUNT_PROBLEM);
  expect(amountProblem("½x")).toBe(AMOUNT_PROBLEM);
  expect(parseAmount("2-3")).toBeNull();
  expect(parseAmount("ca. 200")).toBeNull();
});
