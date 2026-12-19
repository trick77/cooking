// The library's filter and sort definitions: option lists, label copy and the
// URL query the library keeps its whole filter state in (mirrors RecipeQuery,
// `collection` is the collection page's parameter).

import type { RecipeQuery, RecipeSort, Season } from "../../api/types";
import type { IconName } from "../../components/Icon";

export type FilterKey =
  "max_minutes" | "cuisine" | "tag" | "season" | "min_rating";

export interface FilterOption {
  value: string;
  label: string;
  icon?: IconName;
}

export interface FilterDef {
  key: FilterKey;
  /** Chip label without a value ("Dauer"). */
  label: string;
  /** Sheet title. */
  title: string;
  /** null means the options come from the API (cuisine, tag). */
  options: FilterOption[] | null;
}

export const SEASONS: Season[] = ["spring", "summer", "autumn", "winter"];

export const FILTERS: FilterDef[] = [
  {
    key: "max_minutes",
    label: "Dauer",
    title: "Zubereitungsdauer",
    options: [
      { value: "20", label: "bis 20 Min." },
      { value: "30", label: "bis 30 Min." },
      { value: "45", label: "bis 45 Min." },
      { value: "60", label: "bis 60 Min." },
    ],
  },
  { key: "cuisine", label: "Küche", title: "Küche", options: null },
  { key: "tag", label: "Tag", title: "Tags", options: null },
  {
    key: "season",
    label: "Saison",
    title: "Saison",
    options: [
      { value: "spring", label: "Frühling", icon: "sprout" },
      { value: "summer", label: "Sommer", icon: "sun" },
      { value: "autumn", label: "Herbst", icon: "leaf" },
      { value: "winter", label: "Winter", icon: "snow" },
    ],
  },
  {
    key: "min_rating",
    label: "Bewertung",
    title: "Eigene Bewertung",
    options: [
      { value: "3", label: "ab 3 Sternen" },
      { value: "4", label: "ab 4 Sternen" },
      { value: "5", label: "ab 5 Sternen" },
    ],
  },
];

export const SORTS: { value: RecipeSort; label: string }[] = [
  { value: "new", label: "Neueste" },
  { value: "cooked", label: "Zuletzt gekocht" },
  { value: "rating", label: "Bewertung" },
  { value: "title", label: "A–Z" },
];

const SORT_LABEL: Record<RecipeSort, string> = {
  new: "Neueste",
  cooked: "Zuletzt gekocht",
  rating: "Bewertung",
  title: "A–Z",
};

export interface LibraryState {
  q: string;
  max_minutes: number | null;
  cuisine: string | null;
  tag: string | null;
  season: Season | null;
  min_rating: number | null;
  sort: RecipeSort;
}

export const EMPTY_STATE: LibraryState = {
  q: "",
  max_minutes: null,
  cuisine: null,
  tag: null,
  season: null,
  min_rating: null,
  sort: "new",
};

function numberParam(value: string | null): number | null {
  return value !== null && /^\d+$/.test(value) ? Number(value) : null;
}

// parseLibraryQuery reads the /rezepte query string; unknown values fall back
// to the empty filter state so a stale or foreign URL can never break the page.
export function parseLibraryQuery(query: string): LibraryState {
  const params = new URLSearchParams(
    query.startsWith("?") ? query.slice(1) : query,
  );
  const season = params.get("season");
  const sort = params.get("sort");
  return {
    q: params.get("q") ?? "",
    max_minutes: numberParam(params.get("max_minutes")),
    cuisine: params.get("cuisine"),
    tag: params.get("tag"),
    season: SEASONS.includes(season as Season) ? (season as Season) : null,
    min_rating: numberParam(params.get("min_rating")),
    sort:
      sort !== null && SORTS.some((s) => s.value === sort)
        ? (sort as RecipeSort)
        : "new",
  };
}

// toQueryString builds the library's query string ("" or "?a=b&c=d"); the
// default sort "new" is the absent parameter, like getRecipes omits it.
export function toQueryString(state: LibraryState): string {
  const params = new URLSearchParams();
  if (state.q !== "") params.set("q", state.q);
  if (state.max_minutes !== null)
    params.set("max_minutes", String(state.max_minutes));
  if (state.cuisine !== null) params.set("cuisine", state.cuisine);
  if (state.tag !== null) params.set("tag", state.tag);
  if (state.season !== null) params.set("season", state.season);
  if (state.min_rating !== null)
    params.set("min_rating", String(state.min_rating));
  if (state.sort !== "new") params.set("sort", state.sort);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

// toRecipeQuery is the same state for the API client.
export function toRecipeQuery(state: LibraryState): RecipeQuery {
  return {
    q: state.q === "" ? undefined : state.q,
    max_minutes: state.max_minutes ?? undefined,
    cuisine: state.cuisine ?? undefined,
    tag: state.tag ?? undefined,
    season: state.season ?? undefined,
    min_rating: state.min_rating ?? undefined,
    sort: state.sort === "new" ? undefined : state.sort,
  };
}

// withFilter sets (or with null clears) one filter.
export function withFilter(
  state: LibraryState,
  key: FilterKey,
  value: string | null,
): LibraryState {
  switch (key) {
    case "max_minutes":
      return { ...state, max_minutes: value === null ? null : Number(value) };
    case "cuisine":
      return { ...state, cuisine: value };
    case "tag":
      return { ...state, tag: value };
    case "season":
      return { ...state, season: value as Season | null };
    case "min_rating":
      return { ...state, min_rating: value === null ? null : Number(value) };
  }
}

// clearFilters drops the five filters but keeps the search text and sorting.
export function clearFilters(state: LibraryState): LibraryState {
  return {
    ...state,
    max_minutes: null,
    cuisine: null,
    tag: null,
    season: null,
    min_rating: null,
  };
}

// filterValue is a filter's current value as written to the URL.
export function filterValue(
  state: LibraryState,
  key: FilterKey,
): string | null {
  switch (key) {
    case "max_minutes":
      return state.max_minutes === null ? null : String(state.max_minutes);
    case "cuisine":
      return state.cuisine;
    case "tag":
      return state.tag;
    case "season":
      return state.season;
    case "min_rating":
      return state.min_rating === null ? null : String(state.min_rating);
  }
}

export function activeFilterCount(state: LibraryState): number {
  return FILTERS.filter((def) => filterValue(state, def.key) !== null).length;
}

function optionLabel(def: FilterDef, value: string): string {
  const match = def.options?.find((option) => option.value === value);
  return match === undefined ? value : match.label;
}

// chipLabel is the mock's chipLabel: "Dauer" or "Dauer: bis 30 Min.".
export function chipLabel(def: FilterDef, state: LibraryState): string {
  const value = filterValue(state, def.key);
  return value === null
    ? def.label
    : `${def.label}: ${optionLabel(def, value)}`;
}

export function sortLabel(sort: RecipeSort): string {
  return SORT_LABEL[sort];
}
