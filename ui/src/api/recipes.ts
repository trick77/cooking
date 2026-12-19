// Recipe endpoints: home feed, list/search, single recipe, rating, cook log,
// plus the tag/cuisine vocabularies.

import { API_BASE, requestJSON, requestVoid } from "./http";
import type {
  CookLogEntry,
  Home,
  Recipe,
  RecipeCard,
  RecipeInput,
  RecipeQuery,
  SaveResult,
} from "./types";

// getHome is the "Heute" feed.
export function getHome(): Promise<Home> {
  return requestJSON<Home>(
    `${API_BASE}/home`,
    "Der Startbildschirm konnte nicht geladen werden.",
  );
}

// getSurprise picks one random recipe ("Überrasch mich").
export function getSurprise(): Promise<RecipeCard | null> {
  return requestJSON<{ recipe: RecipeCard | null }>(
    `${API_BASE}/home/surprise`,
    "Die Überraschung hat nicht geklappt.",
  ).then((body) => body.recipe);
}

// getRecipes lists and filters; empty query fields are omitted from the URL.
export function getRecipes(query?: RecipeQuery): Promise<RecipeCard[]> {
  const params = new URLSearchParams();
  if (query?.q) params.set("q", query.q);
  if (query?.max_minutes != null)
    params.set("max_minutes", String(query.max_minutes));
  if (query?.cuisine) params.set("cuisine", query.cuisine);
  if (query?.tag) params.set("tag", query.tag);
  if (query?.season) params.set("season", query.season);
  if (query?.min_rating != null)
    params.set("min_rating", String(query.min_rating));
  if (query?.collection != null)
    params.set("collection", String(query.collection));
  if (query?.sort) params.set("sort", query.sort);
  const qs = params.toString();
  return requestJSON<{ recipes: RecipeCard[] }>(
    `${API_BASE}/recipes${qs ? `?${qs}` : ""}`,
    "Die Rezepte konnten nicht geladen werden.",
  ).then((body) => body.recipes);
}

export function getRecipe(id: number): Promise<Recipe> {
  return requestJSON<Recipe>(
    `${API_BASE}/recipes/${id}`,
    "Das Rezept konnte nicht geladen werden.",
  );
}

// createRecipe posts a draft. Without `force` a similar title answers 409
// (SaveConflictError with `similar`), the same source URL always 409 with
// `duplicateOf`.
export function createRecipe(
  input: RecipeInput,
  options?: { force?: boolean },
): Promise<SaveResult> {
  const qs = options?.force ? "?force=1" : "";
  return requestJSON<SaveResult>(
    `${API_BASE}/recipes${qs}`,
    "Das Rezept konnte nicht gespeichert werden.",
    {
      method: "POST",
      json: input,
    },
  );
}

export function updateRecipe(
  id: number,
  input: RecipeInput,
): Promise<SaveResult> {
  return requestJSON<SaveResult>(
    `${API_BASE}/recipes/${id}`,
    "Das Rezept konnte nicht gespeichert werden.",
    {
      method: "PUT",
      json: input,
    },
  );
}

export function deleteRecipe(id: number): Promise<void> {
  return requestVoid(
    `${API_BASE}/recipes/${id}`,
    "Das Rezept konnte nicht gelöscht werden.",
    {
      method: "DELETE",
    },
  );
}

// setRating stores 1..5, or null to clear.
export function setRating(id: number, rating: number | null): Promise<void> {
  return requestVoid(
    `${API_BASE}/recipes/${id}/rating`,
    "Die Bewertung konnte nicht gespeichert werden.",
    {
      method: "PUT",
      json: { rating },
    },
  );
}

// logCooked adds a "gekocht" entry; cooked_on defaults to today on the server.
export function logCooked(
  id: number,
  entry: { cooked_on?: string; note: string },
): Promise<CookLogEntry> {
  return requestJSON<CookLogEntry>(
    `${API_BASE}/recipes/${id}/cooked`,
    "Der Eintrag konnte nicht gespeichert werden.",
    {
      method: "POST",
      json: entry,
    },
  );
}

export function deleteCooked(id: number, cookedId: number): Promise<void> {
  return requestVoid(
    `${API_BASE}/recipes/${id}/cooked/${cookedId}`,
    "Der Eintrag konnte nicht gelöscht werden.",
    {
      method: "DELETE",
    },
  );
}

export function getTags(): Promise<string[]> {
  return requestJSON<{ tags: string[] }>(
    `${API_BASE}/tags`,
    "Die Tags konnten nicht geladen werden.",
  ).then((body) => body.tags);
}

export function getCuisines(): Promise<string[]> {
  return requestJSON<{ cuisines: string[] }>(
    `${API_BASE}/cuisines`,
    "Die Küchen konnten nicht geladen werden.",
  ).then((body) => body.cuisines);
}
