// useMediaQuery keeps a CSS breakpoint as React state (the frame switches
// between tab bar and sidebar in JS, mirroring its media queries).

import { useSyncExternalStore } from "react";

type Listener = () => void;

function mediaQueryList(query: string): MediaQueryList | null {
  return typeof window.matchMedia === "function"
    ? window.matchMedia(query)
    : null;
}

function subscribeToQuery(query: string, onChange: Listener): Listener {
  const list = mediaQueryList(query);
  if (list === null) return () => {};
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => subscribeToQuery(query, onChange),
    () => mediaQueryList(query)?.matches ?? false,
    () => false,
  );
}

// The frame's breakpoints (kept in sync with index.css).
export const DESKTOP_QUERY = "(min-width: 768px)";
export const WIDE_QUERY = "(min-width: 1100px)";
