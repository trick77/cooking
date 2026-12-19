// Chip is the mock's pill-shaped filter/choice button (.chip): pass `on` for
// the selected look, `reset` for the "Zurücksetzen" variant, `small` for .sm.

import type { ButtonHTMLAttributes, ReactElement } from "react";

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  on?: boolean;
  reset?: boolean;
  small?: boolean;
}

export function Chip({
  on,
  reset,
  small,
  className,
  type = "button",
  ...rest
}: ChipProps): ReactElement {
  const classes = [
    "chip",
    on ? "on" : null,
    reset ? "reset" : null,
    small ? "sm" : null,
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return <button {...rest} type={type} className={classes} />;
}
