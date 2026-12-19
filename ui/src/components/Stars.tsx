// Stars shows a rating: read-only as gold stars (mock `.stars`), or as tappable
// star buttons (`.starbtns`) when onChange is given.

import type { ReactElement } from "react";

import { Icon } from "./Icon";

export interface StarsProps {
  value: number | null;
  /** Interactive rating; a tap on star i calls onChange(i). */
  onChange?: (value: number) => void;
  size?: number;
}

export function Stars({
  value,
  onChange,
  size = 13,
}: StarsProps): ReactElement {
  const filled = value ?? 0;
  if (onChange === undefined) {
    if (value === null || value === 0) {
      return <span className="unrated">unbewertet</span>;
    }
    return (
      <span className="stars" aria-label={`${value} von 5 Sternen`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={i <= filled ? undefined : "off"}>
            <Icon name="star" size={size} />
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="starbtns" role="group" aria-label="Bewertung">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          className={i <= filled ? "starbtn on" : "starbtn"}
          aria-label={`${i} von 5 Sternen`}
          onClick={() => onChange(i)}
        >
          <Icon name="star" size={size + 11} />
        </button>
      ))}
    </span>
  );
}
