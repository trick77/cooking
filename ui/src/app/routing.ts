// The router: a Route union for every page, path parsing/building, navigation
// via history.pushState (popstate keeps useRoute in sync), and a <Link> that
// intercepts plain left clicks. Patterned after loom's chat/routing.ts.

import { createElement, useCallback, useEffect, useState } from "react";
import type { AnchorHTMLAttributes, MouseEvent, ReactElement } from "react";

// ROUTE_PATTERNS lists every path the app answers, for reference and tests.
export const ROUTE_PATTERNS = [
  "/",
  "/rezepte",
  "/rezepte/:id",
  "/rezepte/:id/kochen",
  "/rezepte/:id/bearbeiten",
  "/neu",
  "/sammlungen/:id",
  "/einkauf",
] as const;

export type Route =
  | { name: "home" }
  // The library keeps its query string (filters, sort) across navigations.
  | { name: "library"; query: string }
  | { name: "recipe"; id: number }
  // Cook mode carries the servings chosen on the recipe page as ?p=.
  | { name: "cook"; id: number; servings?: number }
  | { name: "edit"; id: number }
  | { name: "new" }
  | { name: "collection"; id: number }
  | { name: "shopping" };

function parseId(segment: string): number | null {
  if (!/^\d+$/.test(segment)) return null;
  return Number(segment);
}

// routeFromPath parses a path (optionally with a query string) into a Route.
// Anything unknown falls back to home.
export function routeFromPath(path: string, search = ""): Route {
  let pathname = path;
  let query = search;
  const q = path.indexOf("?");
  if (q >= 0) {
    pathname = path.slice(0, q);
    query = path.slice(q);
  }
  if (query !== "" && !query.startsWith("?")) query = `?${query}`;
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }

  if (pathname === "/") return { name: "home" };
  if (pathname === "/neu") return { name: "new" };
  if (pathname === "/einkauf") return { name: "shopping" };
  if (pathname === "/rezepte") return { name: "library", query };
  if (pathname.startsWith("/rezepte/")) {
    const rest = pathname.slice("/rezepte/".length);
    const segments = rest.split("/");
    const id = parseId(segments[0]);
    if (id !== null) {
      if (segments.length === 1) return { name: "recipe", id };
      if (segments.length === 2 && segments[1] === "kochen") {
        const p = new URLSearchParams(query).get("p");
        const servings =
          p !== null && /^\d+$/.test(p) && Number(p) > 0
            ? Number(p)
            : undefined;
        return servings === undefined
          ? { name: "cook", id }
          : { name: "cook", id, servings };
      }
      if (segments.length === 2 && segments[1] === "bearbeiten")
        return { name: "edit", id };
    }
    return { name: "home" };
  }
  if (pathname.startsWith("/sammlungen/")) {
    const id = parseId(pathname.slice("/sammlungen/".length));
    if (id !== null) return { name: "collection", id };
    return { name: "home" };
  }
  return { name: "home" };
}

export function routeFromLocation(): Route {
  return routeFromPath(window.location.pathname, window.location.search);
}

// pathForRoute builds the URL for a route (library carries its query string).
export function pathForRoute(route: Route): string {
  switch (route.name) {
    case "home":
      return "/";
    case "library":
      return `/rezepte${route.query}`;
    case "recipe":
      return `/rezepte/${route.id}`;
    case "cook":
      return route.servings === undefined
        ? `/rezepte/${route.id}/kochen`
        : `/rezepte/${route.id}/kochen?p=${route.servings}`;
    case "edit":
      return `/rezepte/${route.id}/bearbeiten`;
    case "new":
      return "/neu";
    case "collection":
      return `/sammlungen/${route.id}`;
    case "shopping":
      return "/einkauf";
  }
}

// NAVIGATE_EVENT wakes useRoute up after a navigation of ours. A browser
// back/forward arrives as popstate instead, so the two are told apart: the
// scroll handling resets on a navigation and restores on popstate.
export const NAVIGATE_EVENT = "cooking:navigate";

// HistoryState is what a pushed entry carries: its key (the scroll positions
// live by it) and the mark that the app, not the browser, made the entry. The
// key is unique across page loads too: it starts from the clock and the random
// part, so entries of an earlier load never collide with this one's.
interface HistoryState {
  app?: boolean;
  key?: string;
}

const pageID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
let entrySeq = 0;

function newEntryKey(): string {
  entrySeq += 1;
  return `${pageID}-${entrySeq}`;
}
// pushedFrom is the path the current entry was pushed from: the entry behind
// the one showing now, when the app made it.
let pushedFrom: string | null = null;

// historyKey is the current entry's key ("" for an entry the browser made).
export function historyKey(): string {
  return (window.history.state as HistoryState | null)?.key ?? "";
}

// hasInAppHistory reports whether the app pushed the entry now showing: a
// directly opened link has nothing of ours behind it to go back to.
export function hasInAppHistory(): boolean {
  return (window.history.state as HistoryState | null)?.app === true;
}

// replaceRoute swaps the current history entry for the route: after a save the
// form's entry must not stay behind in the back button.
export function replaceRoute(route: Route): void {
  window.history.replaceState(
    { app: true, key: historyKey() } satisfies HistoryState,
    "",
    pathForRoute(route),
  );
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

// backToRecipe leaves a screen that belongs to one recipe (cook mode, the edit
// form): history.back() when the entry behind is that recipe, else this entry
// becomes the recipe (a form opened by its URL still lands on its recipe).
export function backToRecipe(id: number): void {
  if (hasInAppHistory() && pushedFrom === `/rezepte/${id}`) {
    window.history.back();
    return;
  }
  replaceRoute({ name: "recipe", id });
}

// backToLibrary is a page's "Zurück" fallback: with no in-app history behind it
// (a directly opened link) there is nothing to go back to, so it goes to the
// library instead of doing nothing.
export function backToLibrary(): void {
  if (hasInAppHistory()) {
    window.history.back();
    return;
  }
  replaceRoute({ name: "library", query: "" });
}

// navigate pushes the route (same-page navigations keep their history entry)
// and wakes useRoute up.
export function navigate(route: Route): void {
  const path = pathForRoute(route);
  // The library and cook mode own their query strings (the filters, the chosen
  // servings), so there pathname + query decides whether this is a new history
  // entry. Every other route compares plain paths, so a foreign query (?utm=, a
  // callback's) never turns a same-page navigation into a history entry.
  const current =
    route.name === "library" || route.name === "cook"
      ? window.location.pathname + window.location.search
      : window.location.pathname;
  if (current !== path) {
    pushedFrom = window.location.pathname + window.location.search;
    window.history.pushState(
      { app: true, key: newEntryKey() } satisfies HistoryState,
      "",
      path,
    );
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

// useRoute tracks the current route across navigate() and history back/forward.
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => routeFromLocation());
  useEffect(() => {
    const update = () => setRoute(routeFromLocation());
    window.addEventListener("popstate", update);
    window.addEventListener(NAVIGATE_EVENT, update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener(NAVIGATE_EVENT, update);
    };
  }, []);
  return route;
}

export interface LinkProps extends Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  "href"
> {
  route: Route;
}

// Link is a real <a href> that navigates in-app on plain left clicks and
// leaves modified clicks (new tab) to the browser.
export function Link({
  route,
  onClick,
  target,
  ...rest
}: LinkProps): ReactElement {
  const handleClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event);
      if (event.defaultPrevented) return;
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      if (target !== undefined && target !== "_self") return;
      event.preventDefault();
      navigate(route);
    },
    [onClick, route, target],
  );
  return createElement("a", {
    ...rest,
    target,
    href: pathForRoute(route),
    onClick: handleClick,
  });
}
