// What the detail and cook pages show while the recipe is not ready: the
// spinner, the "Rezept nicht gefunden" empty state, or the error with retry.

import type { ReactElement } from "react";

import { Link } from "../../app/routing";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { Spinner } from "../../components/Spinner";
import type { RecipeStatus } from "./useRecipe";

export interface LoadFallbackProps {
  status: RecipeStatus;
  error: string | null;
  onRetry: () => void;
}

export function LoadFallback({
  status,
  error,
  onRetry,
}: LoadFallbackProps): ReactElement {
  if (status === "notfound") {
    return (
      <div className="screen">
        <EmptyState
          title="Rezept nicht gefunden"
          actions={
            <Link
              route={{ name: "library", query: "" }}
              className="btn primary"
            >
              Zu den Rezepten
            </Link>
          }
        >
          Dieses Rezept gibt es nicht (mehr).
        </EmptyState>
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="screen">
        <EmptyState
          title="Etwas ist schiefgelaufen"
          actions={
            <Button variant="primary" onClick={onRetry}>
              Erneut versuchen
            </Button>
          }
        >
          {error ?? "Das Rezept konnte nicht geladen werden."}
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="screen">
      <Spinner label="Rezept wird geladen" />
    </div>
  );
}
