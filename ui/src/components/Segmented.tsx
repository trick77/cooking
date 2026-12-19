// Segmented is the mock's `.segment`: a small group of choices (Automatisch /
// Hell / Dunkel and friends) with one selected item.

import type { ReactElement } from "react";

import { Icon } from "./Icon";
import type { IconName } from "./Icon";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
}

export interface SegmentedProps<T extends string> {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  label?: string;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: SegmentedProps<T>): ReactElement {
  return (
    <div className="segment" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? "on" : undefined}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.icon === undefined ? null : (
            <Icon name={option.icon} size={18} />
          )}
          {option.label}
        </button>
      ))}
    </div>
  );
}
