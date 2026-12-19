// Importer endpoints: turn a recipe URL into a draft.

import { API_BASE, requestJSON } from "./http";
import type { ImportResult } from "./types";

// importURL fetches the page behind `url` and returns a draft, or the
// duplicate/similar pointers when the recipe is already known.
export function importURL(url: string): Promise<ImportResult> {
  return requestJSON<ImportResult>(
    `${API_BASE}/import/url`,
    "Das Rezept konnte nicht importiert werden.",
    {
      method: "POST",
      json: { url },
    },
  );
}
