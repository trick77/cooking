// SmilingPot is the smiling pot of the locked screens (mock DOODLE_POT),
// redrawn in the hero illustration's stroke style: gold stroke with round caps
// and a gold tint fill (.smiling-pot in index.css). The stroke is heavier than
// the hero's 2.8 and the tint stronger, so the pot reads clearly on cream and
// on the dark background alike.

import type { ReactElement } from "react";

export function SmilingPot(): ReactElement {
  return (
    <svg className="smiling-pot" viewBox="0 0 120 100" aria-hidden="true">
      <g className="steam">
        <path d="M46 34c-5-7 5-10 0-18" />
        <path d="M62 36c-5-8 5-12 0-20" />
        <path d="M78 34c-5-7 5-10 0-18" />
      </g>
      <path d="M12 54c-6 1-7 9 0 10" />
      <path d="M108 54c7 0 8 9 1 10" />
      <path className="tint" d="M24 48c-1 20 4 38 36 38s38-17 36-38z" />
      <path d="M16 47c20-3 68-4 90 0" />
      <path d="M48 62c1 3 4 3 5 0" />
      <path d="M68 62c1 3 4 3 5 0" />
      <path d="M54 71c4 4 10 4 14 0" />
    </svg>
  );
}
