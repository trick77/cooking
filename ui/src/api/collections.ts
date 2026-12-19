// Collection endpoints: named recipe collections ("Sammlungen").

import { API_BASE, requestJSON, requestVoid } from "./http";
import type { Collection } from "./types";

export function listCollections(): Promise<Collection[]> {
  return requestJSON<{ collections: Collection[] }>(
    `${API_BASE}/collections`,
    "Die Sammlungen konnten nicht geladen werden.",
  ).then((body) => body.collections);
}

export function createCollection(name: string): Promise<Collection> {
  return requestJSON<Collection>(
    `${API_BASE}/collections`,
    "Die Sammlung konnte nicht angelegt werden.",
    {
      method: "POST",
      json: { name },
    },
  );
}

export function renameCollection(
  id: number,
  name: string,
): Promise<Collection> {
  return requestJSON<Collection>(
    `${API_BASE}/collections/${id}`,
    "Die Sammlung konnte nicht umbenannt werden.",
    {
      method: "PUT",
      json: { name },
    },
  );
}

export function deleteCollection(id: number): Promise<void> {
  return requestVoid(
    `${API_BASE}/collections/${id}`,
    "Die Sammlung konnte nicht gelöscht werden.",
    {
      method: "DELETE",
    },
  );
}

export function addRecipeToCollection(
  id: number,
  recipeId: number,
): Promise<void> {
  return requestVoid(
    `${API_BASE}/collections/${id}/recipes/${recipeId}`,
    "Das Rezept konnte nicht hinzugefügt werden.",
    { method: "PUT" },
  );
}

export function removeRecipeFromCollection(
  id: number,
  recipeId: number,
): Promise<void> {
  return requestVoid(
    `${API_BASE}/collections/${id}/recipes/${recipeId}`,
    "Das Rezept konnte nicht entfernt werden.",
    { method: "DELETE" },
  );
}
