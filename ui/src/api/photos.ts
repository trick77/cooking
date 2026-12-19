// Photo endpoints: upload, delete and the image URLs to render.

import { API_BASE, requestJSON, requestVoid } from "./http";
import type { Photo } from "./types";

export type PhotoSize = "large" | "small";

// photoURL is the image address for a photo id (same-origin, cookie-protected).
export function photoURL(id: number, size: PhotoSize): string {
  return `${API_BASE}/photos/${id}/${size}`;
}

// uploadPhoto posts a file in the multipart field "photo".
export function uploadPhoto(recipeId: number, file: File): Promise<Photo> {
  const body = new FormData();
  body.append("photo", file);
  return requestJSON<Photo>(
    `${API_BASE}/recipes/${recipeId}/photos`,
    "Das Foto konnte nicht hochgeladen werden.",
    {
      method: "POST",
      body,
    },
  );
}

export function deletePhoto(recipeId: number, photoId: number): Promise<void> {
  return requestVoid(
    `${API_BASE}/recipes/${recipeId}/photos/${photoId}`,
    "Das Foto konnte nicht gelöscht werden.",
    {
      method: "DELETE",
    },
  );
}
