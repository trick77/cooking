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
  | { name: "cook"; id: number }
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
      if (segments.length === 2 && segments[1] === "kochen")
        return { name: "cook", id };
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
      return `/rezepte/${route.id}/kochen`;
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

// navigate pushes the route (same-page navigations keep their history entry)
// and wakes useRoute up.
export function navigate(route: Route): void {
  const path = pathForRoute(route);
  // The library owns its query string (its filters), so there pathname + query
  // decides whether this is a new history entry: clearing the filters must
  // clear the URL. Every other route compares plain paths, so a foreign query
  // (?utm=, a callback's) never turns a same-page navigation into a history
  // entry.
  const current =
    route.name === "library"
      ? window.location.pathname + window.location.search
      : window.location.pathname;
  if (current !== path) {
    window.history.pushState({}, "", path);
  }
  window.dispatchEvent(new PopStateEvent("popstate"));
}

// useRoute tracks the current route across navigate() and history back/forward.
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => routeFromLocation());
  useEffect(() => {
    const update = () => setRoute(routeFromLocation());
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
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
