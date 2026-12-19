// Loading one recipe for the detail and cook pages: the state machine around
// getRecipe (404 is its own state, everything else is an error with text).

import { useCallback, useEffect, useState } from "react";

import { ApiError } from "../../api/http";
import { getRecipe } from "../../api/recipes";
import type { Recipe } from "../../api/types";

export type RecipeStatus = "loading" | "ready" | "notfound" | "error";

export interface RecipeState {
  recipe: Recipe | null;
  status: RecipeStatus;
  error: string | null;
  reload: () => Promise<void>;
}

// messageOf turns an unknown thrown value into a German message.
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Etwas ist schiefgelaufen.";
}

interface Loaded {
  id: number;
  status: RecipeStatus;
  recipe: Recipe | null;
  error: string | null;
}

export function useRecipe(id: number): RecipeState {
  const [loaded, setLoaded] = useState<Loaded>({
    id,
    status: "loading",
    recipe: null,
    error: null,
  });

  const reload = useCallback((): Promise<void> => {
    return getRecipe(id)
      .then((recipe) => {
        setLoaded({ id, status: "ready", recipe, error: null });
      })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 404) {
          setLoaded({ id, status: "notfound", recipe: null, error: null });
          return;
        }
        setLoaded({
          id,
          status: "error",
          recipe: null,
          error: messageOf(err),
        });
      });
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // While another id is being fetched, the old recipe must not show.
  const stale = loaded.id !== id;
  return {
    recipe: stale ? null : loaded.recipe,
    status: stale ? "loading" : loaded.status,
    error: loaded.error,
    reload,
  };
}
