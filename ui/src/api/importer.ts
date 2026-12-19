// Importer endpoints: turn a recipe URL into a draft.

import { API_BASE, ApiError, request } from "./http";
import type { ImportResult } from "./types";

const STREAM_TYPE = "application/x-ndjson";
const FALLBACK = "Das Rezept konnte nicht importiert werden.";

// ImportProgress is where the running import stands: the page is fetched, the
// model reads it, the model writes the draft (with running counts).
export interface ImportProgress {
  stage: "fetch" | "read" | "write";
  /** The recipe's name as the page has it, once known. */
  title?: string;
  ingredients?: number;
  steps?: number;
}

// ImportEvent is one line of the streamed answer.
interface ImportEvent {
  progress?: ImportProgress;
  result?: ImportResult;
  error?: string;
  status?: number;
}

// importURL fetches the page behind `url` and returns a draft, or the
// duplicate/similar pointers when the recipe is already known. onProgress is
// called as the server moves on; aborting `signal` stops the import there too.
export async function importURL(
  url: string,
  onProgress: (progress: ImportProgress) => void,
  signal: AbortSignal,
): Promise<ImportResult> {
  const response = await request(`${API_BASE}/import/url`, FALLBACK, {
    method: "POST",
    headers: { Accept: STREAM_TYPE },
    json: { url },
    signal,
  });
  // Answers that need no work (a known recipe) come as plain JSON.
  const type = response.headers.get("Content-Type") ?? "";
  if (!type.startsWith(STREAM_TYPE) || response.body === null) {
    return (await response.json()) as ImportResult;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  for (;;) {
    // A lost connection rejects with the browser's own English text.
    const { done, value } = await reader.read().catch((error: unknown) => {
      if (signal.aborted) throw error;
      throw new ApiError(502, FALLBACK);
    });
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const event = JSON.parse(line) as ImportEvent;
      if (event.result) return event.result;
      if (event.error !== undefined) {
        throw new ApiError(event.status ?? 502, event.error);
      }
      if (event.progress) onProgress(event.progress);
    }
  }
  // Cut off before the result.
  throw new ApiError(502, FALLBACK);
}
