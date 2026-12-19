// HeroPot is the hero spot illustration (mock HERO_ILLU, kept exactly):
// a pot whose lid is lifted askew by steam, drawn for viewBox 0 0 100 100.

import type { ReactElement } from "react";

export function HeroPot(): ReactElement {
  return (
    <svg className="hero-doodle" viewBox="0 0 100 100" aria-hidden="true">
      <g transform="translate(100 0) scale(-1 1)">
        <g transform="rotate(-8 50 50) translate(-3 -3)">
          <g className="steam">
            <path d="M80 47c5-3 6-8 2-12s-3-9 2-12" />
            <path d="M89 40c4-3 4-7 1-10s-3-7 1-10" />
          </g>
          <path d="M24 61c-7 0-9 3-9 5.500s2 5.500 9 5.500M76 61c7 0 9 3 9 5.500s-2 5.500-9 5.500" />
          <path
            className="hd-tint"
            d="M24 55V70C24 80 31 86 40 86H60C69 86 76 80 76 70V55z"
          />
          <path d="M19 55H81" />
          <g transform="rotate(-12 50 42)">
            <circle className="hd-tint" cx="50" cy="23.500" r="3.600" />
            <path
              className="hd-tint"
              d="M23 42C23 33 35 28 50 28C65 28 77 33 77 42z"
            />
          </g>
        </g>
      </g>
    </svg>
  );
}
