// parseAmount: the amount field accepts decimals with dot or comma and
// fractions.

import { parseAmount } from "./amount";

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
