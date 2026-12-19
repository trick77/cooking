// Spinner is the mock's .spin ring for loading states.

import type { ReactElement } from "react";

export function Spinner({ label = "Lädt" }: { label?: string }): ReactElement {
  return <div className="spin" role="status" aria-label={label} />;
}
