// RecipeCard: the season mark follows the mock ("Immer" for all-year, dimmed
// when out of season) and a recipe without a time shows none.

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { RecipeCard as RecipeCardData } from "../api/types";

import { RecipeCard } from "./RecipeCard";

function card(over: Partial<RecipeCardData>): RecipeCardData {
  return {
    id: 1,
    title: "Suppe",
    total_min: 30,
    rating: null,
    last_cooked: null,
    cooked_count: 0,
    seasons: [],
    photo_id: null,
    ...over,
  };
}

// A January day: the mark's "current season" is the winter, whatever the day
// the suite runs on.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 15));
});

afterEach(() => {
  vi.useRealTimers();
});

test("an all-year recipe reads Immer and is not dimmed", () => {
  render(<RecipeCard card={card({ seasons: [] })} />);
  const mark = screen.getByText("Immer");
  expect(mark).toBeInTheDocument();
  expect(mark.className).not.toContain("off");
});

test("an out-of-season recipe keeps its season, dimmed", () => {
  render(<RecipeCard card={card({ seasons: ["summer"] })} />);
  const mark = screen.getByText("Sommer");
  expect(mark).toBeInTheDocument();
  expect(mark.className).toContain("off");
});

test("an in-season recipe shows the season undimmed", () => {
  render(<RecipeCard card={card({ seasons: ["winter"] })} />);
  const mark = screen.getByText("Winter");
  expect(mark).toBeInTheDocument();
  expect(mark.className).not.toContain("off");
});

test("a recipe without a total time shows no clock line", () => {
  const { container } = render(<RecipeCard card={card({ total_min: 0 })} />);
  expect(container.textContent).not.toContain("Min.");
  render(<RecipeCard card={card({ total_min: 25 })} />);
  expect(screen.getByText("25 Min.")).toBeInTheDocument();
});
