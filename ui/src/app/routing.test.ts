// Routing: path parsing/building round trip for every route, unknown -> home.

import { vi } from "vitest";

import {
  backToLibrary,
  backToRecipe,
  historyKey,
  navigate,
  pathForRoute,
  routeFromPath,
  ROUTE_PATTERNS,
} from "./routing";
import type { Route } from "./routing";

test("every route path round-trips through routeFromPath/pathForRoute", () => {
  const paths: string[] = [
    "/",
    "/rezepte",
    "/rezepte?sort=title",
    "/rezepte/3",
    "/rezepte/3/kochen",
    "/rezepte/3/bearbeiten",
    "/neu",
    "/sammlungen/7",
    "/einkauf",
  ];
  for (const path of paths) {
    expect(pathForRoute(routeFromPath(path))).toBe(path);
  }
});

test("the library keeps its query string", () => {
  expect(routeFromPath("/rezepte?sort=title&q=suppe")).toEqual({
    name: "library",
    query: "?sort=title&q=suppe",
  });
  expect(pathForRoute({ name: "library", query: "?sort=rating" })).toBe(
    "/rezepte?sort=rating",
  );
  expect(routeFromPath("/rezepte")).toEqual({ name: "library", query: "" });
});

test("unknown paths fall back to home", () => {
  const unknown = [
    "/was",
    "/rezepte/abc",
    "/rezepte/3/xyz",
    "/rezepte/3/kochen/mehr",
    "/sammlungen/x",
    "/sammlungen/",
    "",
  ];
  for (const path of unknown) {
    expect(routeFromPath(path)).toEqual({ name: "home" });
  }
});

test("ids are numbers in the route", () => {
  expect(routeFromPath("/rezepte/42")).toEqual({ name: "recipe", id: 42 });
  expect(routeFromPath("/rezepte/42/kochen")).toEqual({ name: "cook", id: 42 });
  expect(routeFromPath("/rezepte/42/bearbeiten")).toEqual({
    name: "edit",
    id: 42,
  });
  expect(routeFromPath("/neu")).toEqual({ name: "new" });
  expect(routeFromPath("/einkauf")).toEqual({ name: "shopping" });
});

test("navigate() lets the library clear its query and ignores foreign ones", () => {
  const push = vi.spyOn(window.history, "pushState");
  try {
    // The library owns its query: clearing the filters must clear the URL.
    window.history.pushState({}, "", "/rezepte?q=suppe");
    push.mockClear();
    navigate({ name: "library", query: "" });
    expect(window.location.pathname + window.location.search).toBe("/rezepte");
    expect(push).toHaveBeenCalledTimes(1);

    // Navigating to where we already are adds no history entry.
    navigate({ name: "library", query: "" });
    expect(push).toHaveBeenCalledTimes(1);

    // A changed query is a new history entry.
    navigate({ name: "library", query: "?q=salat" });
    expect(window.location.search).toBe("?q=salat");
    expect(push).toHaveBeenCalledTimes(2);

    // Other routes keep ignoring a foreign query (?utm=, a callback's).
    window.history.pushState({}, "", "/einkauf?utm=mail");
    push.mockClear();
    navigate({ name: "shopping" });
    expect(push).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?utm=mail");
  } finally {
    push.mockRestore();
    window.history.pushState({}, "", "/");
  }
});

test("ROUTE_PATTERNS lists the routes the app answers", () => {
  expect([...ROUTE_PATTERNS]).toEqual([
    "/",
    "/rezepte",
    "/rezepte/:id",
    "/rezepte/:id/kochen",
    "/rezepte/:id/bearbeiten",
    "/neu",
    "/sammlungen/:id",
    "/einkauf",
  ]);
  const sample: Route[] = [
    { name: "home" },
    { name: "library", query: "" },
    { name: "recipe", id: 1 },
    { name: "cook", id: 1 },
    { name: "edit", id: 1 },
    { name: "new" },
    { name: "collection", id: 1 },
    { name: "shopping" },
  ];
  for (const route of sample) {
    expect(pathForRoute(route)).not.toBe("");
  }
});

test("backToLibrary backs out of an in-app entry, and replaces a direct link", () => {
  const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

  // A directly opened link has nothing behind it: the library replaces it.
  window.history.replaceState({}, "", "/rezepte/5");
  backToLibrary();
  expect(back).not.toHaveBeenCalled();
  expect(window.location.pathname).toBe("/rezepte");

  // An entry the app pushed has: back.
  window.history.replaceState({}, "", "/");
  navigate({ name: "recipe", id: 5 });
  backToLibrary();
  expect(back).toHaveBeenCalledTimes(1);
  back.mockRestore();
});

test("backToRecipe goes back to its recipe, else lands on it", () => {
  const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

  // Cook mode entered from the recipe: one entry back.
  window.history.replaceState({}, "", "/rezepte/5");
  navigate({ name: "cook", id: 5 });
  backToRecipe(5);
  expect(back).toHaveBeenCalledTimes(1);

  // A cook link opened on its own: that entry becomes the recipe.
  window.history.replaceState({}, "", "/rezepte/5/kochen");
  backToRecipe(5);
  expect(back).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe("/rezepte/5");
  back.mockRestore();
});

test("the cook route carries the chosen servings in its query", () => {
  expect(routeFromPath("/rezepte/4/kochen?p=8")).toEqual({
    name: "cook",
    id: 4,
    servings: 8,
  });
  expect(pathForRoute({ name: "cook", id: 4, servings: 8 })).toBe(
    "/rezepte/4/kochen?p=8",
  );
  expect(routeFromPath("/rezepte/4/kochen")).toEqual({ name: "cook", id: 4 });
  // A servings value that is no positive number is ignored.
  expect(routeFromPath("/rezepte/4/kochen?p=abc")).toEqual({
    name: "cook",
    id: 4,
  });
  expect(routeFromPath("/rezepte/4/kochen?p=-2")).toEqual({
    name: "cook",
    id: 4,
  });
});

test("history keys are non-empty and unique per pushed entry", () => {
  window.history.replaceState({}, "", "/");
  navigate({ name: "recipe", id: 1 });
  const first = (window.history.state as { key?: string } | null)?.key;
  navigate({ name: "cook", id: 1 });
  const second = (window.history.state as { key?: string } | null)?.key;
  expect(typeof first).toBe("string");
  expect(first).not.toBe("");
  expect(second).not.toBe(first);
  expect(historyKey()).toBe(second);
});
