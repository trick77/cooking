// Routing: path parsing/building round trip for every route, unknown -> home.

import { pathForRoute, routeFromPath, ROUTE_PATTERNS } from "./routing";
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
