// Sheet is the bottom sheet of the mock: backdrop (click closes), grab handle,
// optional title row with a close button, Escape closes too.

import { useEffect } from "react";
import type { ReactElement, ReactNode } from "react";

import { Icon } from "./Icon";

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

export function Sheet({
  open,
  onClose,
  title,
  children,
}: SheetProps): ReactElement | null {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="backdrop" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <i className="grab" />
        {title === undefined ? null : (
          <div className="sheet-head">
            <h2>{title}</h2>
            <button
              type="button"
              className="iconbtn flat"
              aria-label="Schliessen"
              onClick={onClose}
            >
              <Icon name="x" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
