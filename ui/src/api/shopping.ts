// Shopping list endpoints. Every mutation answers with the whole new list.

import { API_BASE, requestJSON } from "./http";
import type { Shopping } from "./types";

export function getShopping(): Promise<Shopping> {
  return requestJSON<Shopping>(
    `${API_BASE}/shopping`,
    "Die Einkaufsliste konnte nicht geladen werden.",
  );
}

export function setShoppingServings(
  recipeId: number,
  servings: number,
): Promise<Shopping> {
  return requestJSON<Shopping>(
    `${API_BASE}/shopping/recipes/${recipeId}`,
    "Die Portionen konnten nicht geändert werden.",
    {
      method: "PUT",
      json: { servings },
    },
  );
}

export function removeShoppingRecipe(recipeId: number): Promise<Shopping> {
  return requestJSON<Shopping>(
    `${API_BASE}/shopping/recipes/${recipeId}`,
    "Das Rezept konnte nicht entfernt werden.",
    {
      method: "DELETE",
    },
  );
}

export function addShoppingItem(name: string): Promise<Shopping> {
  return requestJSON<Shopping>(
    `${API_BASE}/shopping/items`,
    "Der Eintrag konnte nicht hinzugefügt werden.",
    {
      method: "POST",
      json: { name },
    },
  );
}

export function removeShoppingItem(itemId: number): Promise<Shopping> {
  return requestJSON<Shopping>(
    `${API_BASE}/shopping/items/${itemId}`,
    "Der Eintrag konnte nicht entfernt werden.",
    {
      method: "DELETE",
    },
  );
}

export function setShoppingChecked(
  key: string,
  checked: boolean,
): Promise<Shopping> {
  return requestJSON<Shopping>(
    `${API_BASE}/shopping/checked`,
    "Der Haken konnte nicht gesetzt werden.",
    {
      method: "PUT",
      json: { key, checked },
    },
  );
}

// clearShopping empties the whole list: recipes, own entries and their marks
// (DELETE /shopping).
export function clearShopping(): Promise<Shopping> {
  return requestJSON<Shopping>(
    `${API_BASE}/shopping`,
    "Erledigte Einträge konnten nicht entfernt werden.",
    {
      method: "DELETE",
    },
  );
}
