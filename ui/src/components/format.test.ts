// The German formatters.

import {
  formatAmount,
  formatCookedDate,
  formatMinutes,
  seasonLabel,
} from "./format";

function isoOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

test("formatMinutes splits hours and minutes", () => {
  expect(formatMinutes(90)).toBe("1 Std. 30 Min.");
  expect(formatMinutes(60)).toBe("1 Std.");
  expect(formatMinutes(45)).toBe("45 Min.");
  expect(formatMinutes(120)).toBe("2 Std.");
});

test("formatAmount drops trailing zeros", () => {
  expect(formatAmount(1.5)).toBe("1.5");
  expect(formatAmount(2)).toBe("2");
  expect(formatAmount(1.25)).toBe("1.25");
  expect(formatAmount(null)).toBe("");
});

test("formatCookedDate is relative near today, a short date after", () => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  expect(formatCookedDate(isoOf(today))).toBe("heute");
  expect(formatCookedDate(isoOf(new Date(today.getTime() - 86_400_000)))).toBe(
    "gestern",
  );
  expect(
    formatCookedDate(isoOf(new Date(today.getTime() - 2 * 86_400_000))),
  ).toBe("vorgestern");
  expect(
    formatCookedDate(isoOf(new Date(today.getTime() - 3 * 86_400_000))),
  ).toBe("vor 3 Tagen");
  expect(
    formatCookedDate(isoOf(new Date(today.getTime() - 10 * 86_400_000))),
  ).toBe("vor 10 Tagen");
  expect(
    formatCookedDate(isoOf(new Date(today.getTime() - 21 * 86_400_000))),
  ).toBe("vor 3 Wochen");
  expect(formatCookedDate("2020-05-05")).toContain("2020");
});

test("seasonLabel names the seasons", () => {
  expect(seasonLabel("spring")).toBe("Frühling");
  expect(seasonLabel("summer")).toBe("Sommer");
  expect(seasonLabel("autumn")).toBe("Herbst");
  expect(seasonLabel("winter")).toBe("Winter");
});
