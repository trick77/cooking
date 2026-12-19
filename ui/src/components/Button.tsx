// Button is the mock's .btn with its variants (primary, ghost, done, danger,
// locked) and sizes (sm, big), plus the block/grow layout helpers.

import type { ButtonHTMLAttributes, ReactElement } from "react";

export type ButtonVariant = "primary" | "ghost" | "done" | "danger" | "locked";
export type ButtonSize = "sm" | "big";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  grow?: boolean;
}

export function Button({
  variant,
  size,
  block,
  grow,
  className,
  type = "button",
  ...rest
}: ButtonProps): ReactElement {
  const classes = [
    "btn",
    variant,
    size,
    block ? "block" : null,
    grow ? "grow" : null,
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return <button {...rest} type={type} className={classes} />;
}
